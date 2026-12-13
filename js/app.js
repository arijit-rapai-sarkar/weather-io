'use strict';
// ============================================================
// WeatherIQ — Main Application Controller v2.0
// Manages: state, routing, rendering, events, polling, theme,
//          AI Lab, Analytics, Maps, Notifications, AI Assistant,
//          Weather Score, Device Health, Anomalies, PWA
// ============================================================

// ── Application state & persisted preferences ──────────────
function loadUIPrefs() {
  try { return JSON.parse(localStorage.getItem('wiq-prefs') || '{}'); } catch { return {}; }
}
function saveUIPrefs(patch) {
  const next = { ...loadUIPrefs(), ...patch };
  try { localStorage.setItem('wiq-prefs', JSON.stringify(next)); } catch {}
}
const _savedPrefs = loadUIPrefs();

const state = {
  currentPage: 'dashboard',
  theme: localStorage.getItem('wiq-theme') || 'dark',
  autoLocation: !!_savedPrefs.autoLocation,
  autoRefresh: _savedPrefs.autoRefresh !== false,
  userLocation: _savedPrefs.userLocation || null,
  iotData: null,
  aiPrediction: null,
  externalWeather: null,
  savedLocations: [],
  recentSearches: [],
  selectedBentoDay: 0,
  searchQuery: '',
  isLoading: true,
  iotPollingTimer: null,
  searchDebounce: null,
  // New state
  weatherScore: null,
  activityScores: null,
  deviceHealth: null,
  anomalies: null,
  historicalData: null,
  systemAnalytics: null,
  analyticsRange: '24h',
  analyticsSensor: 'temperature',
  exportRange: '24h',
  notifPanelOpen: false,
  assistantPanelOpen: false,
  demoMode: false,
  demoScenario: null,
  settingsTab: 'general',
  notifFilter: 'all',
  lastUpdatedAt: null,
  assistantHistory: [],
  llmConfig: (() => {
    try { return JSON.parse(localStorage.getItem('wiq-llm-config') || 'null'); } catch { return null; }
  })(),
};

// ── Measure icon mappings (use images/icons/*.png instead of emojis) ──
const MEASURE_ICON_FILES = {
  temperature: 'images/icons/temperature.png',
  windSpeed:   'images/icons/wind_speed.png',
  rain:        'images/icons/rainfall.png',
  aqi:         'images/icons/aqi.png',
  airQuality:  'images/icons/air_quality.png',
  uvIndex:     'images/icons/uv_index.png',
  pressure:    'images/icons/air_pressure.png',
  visibility:  'images/icons/visibility.png',
};

const STRICT_MEASURE_EMOJIS = {
  '🌡️': 'temperature',
  '🌡': 'temperature',
  '💧': 'humidity',
  '💨': 'windSpeed',
  '🌧️': 'rain',
  '🌧': 'rain',
  '🫁': 'aqi',
  '🌬️': 'pressure',
  '🌬': 'pressure',
  '👁️': 'visibility',
  '👁': 'visibility',
  '☀️': 'uvIndex',
  '☀': 'uvIndex',
};

function resolveMeasureKey(hint, fallbackEmoji = '') {
  const raw = String(hint || '').trim();
  const emoji = String(fallbackEmoji || '').trim();
  const lower = raw.toLowerCase();

  if (MEASURE_ICON_FILES[raw] || raw === 'humidity' || raw === 'sunlight') return raw;
  if (lower.includes('sunlight') || lower.includes('light sensor')) return 'sunlight';
  if (lower.includes('uv')) return 'uvIndex';
  if (lower.includes('dew point') || lower.includes('temperature') || lower.includes('heat') || lower === 'temp') return 'temperature';
  if (lower.includes('humid')) return 'humidity';
  if (lower.includes('wind')) return 'windSpeed';
  if (lower.includes('rain') || lower.includes('precip')) return 'rain';
  if (lower.includes('air quality')) return 'airQuality';
  if (lower === 'aqi' || lower.includes('aqi')) return 'aqi';
  if (lower.includes('pressure') || lower.includes('barometer')) return 'pressure';
  if (lower.includes('visibility')) return 'visibility';

  if (STRICT_MEASURE_EMOJIS[raw]) return STRICT_MEASURE_EMOJIS[raw];
  if (emoji && STRICT_MEASURE_EMOJIS[emoji]) {
    if ((emoji === '☀️' || emoji === '☀') && lower && !lower.includes('uv')) return null;
    return STRICT_MEASURE_EMOJIS[emoji];
  }
  if (emoji === '🔥') return 'temperature';
  if (emoji === '🧴') return 'uvIndex';
  if (emoji === '😷') return 'airQuality';
  if (emoji === '🌫️' && lower.includes('visibility')) return 'visibility';
  return null;
}

function renderMeasureIcon(hint, fallbackEmoji = '', size = 'sm', alt = '') {
  const key = resolveMeasureKey(hint, fallbackEmoji);
  const cls = `measure-icon measure-icon-${size}`;
  if (key && MEASURE_ICON_FILES[key]) {
    const safeAlt = String(alt || '').replace(/"/g, '&quot;');
    return `<img src="${MEASURE_ICON_FILES[key]}" alt="${safeAlt}" class="${cls}" />`;
  }
  if (key === 'humidity') {
    return `<span class="${cls} measure-icon-svg measure-humidity" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg></span>`;
  }
  if (key === 'sunlight') {
    return `<span class="${cls} measure-icon-svg measure-sun" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg></span>`;
  }
  return fallbackEmoji || hint || '';
}

// ── Sensor definitions ─────────────────────────────────────
const SENSORS = [
  { key: 'temperature', label: 'Temperature', icon: renderMeasureIcon('temperature', '', 'lg'), unit: '°C', color: '#EF4444', sparkColor: '#EF4444' },
  { key: 'humidity', label: 'Humidity', icon: renderMeasureIcon('humidity', '', 'lg'), unit: '%', color: '#3B82F6', sparkColor: '#3B82F6' },
  { key: 'windSpeed', label: 'Wind Speed', icon: renderMeasureIcon('windSpeed', '', 'lg'), unit: 'km/h', color: '#6366F1', sparkColor: '#6366F1' },
  { key: 'rain', label: 'Rainfall', icon: renderMeasureIcon('rain', '', 'lg'), unit: 'mm', color: '#0EA5E9', sparkColor: '#0EA5E9' },
  { key: 'aqi', label: 'Air Quality', icon: renderMeasureIcon('aqi', '', 'lg'), unit: 'AQI', color: '#F59E0B', sparkColor: '#F59E0B' },
  { key: 'uvIndex', label: 'UV Index', icon: renderMeasureIcon('uvIndex', '', 'lg'), unit: 'UV', color: '#F97316', sparkColor: '#F97316' },
  { key: 'pressure', label: 'Pressure', icon: renderMeasureIcon('pressure', '', 'lg'), unit: 'hPa', color: '#8B5CF6', sparkColor: '#8B5CF6' },
  { key: 'visibility', label: 'Visibility', icon: renderMeasureIcon('visibility', '', 'lg'), unit: 'km', color: '#10B981', sparkColor: '#10B981' },
];

// Source badge helpers

// ── Lucide icon updater ────────────────────────────────────
let iconRenderScheduled = false;
function refreshIcons(root = null) {
  if (typeof window === 'undefined' || !window.lucide) return;
  if (root) {
    try { lucide.createIcons({ root }); } catch (e) {}
    return;
  }
  if (!iconRenderScheduled) {
    iconRenderScheduled = true;
    requestAnimationFrame(() => {
      try {
        if (window.lucide) lucide.createIcons();
      } catch (e) {}
      iconRenderScheduled = false;
    });
  }
}

const SOURCE_BADGES = {
  iot: '<span class="badge badge-iot" style="font-size:0.6rem">● LIVE IoT</span>',
  ai: '<span class="badge badge-ai" style="font-size:0.6rem">⬡ AI PREDICTED</span>',
  ext: '<span class="badge badge-ext" style="font-size:0.6rem">↗ EXTERNAL</span>',
  cached: '<span class="badge badge-warning" style="font-size:0.6rem">⏱ CACHED</span>',
  demo: '<span style="padding:2px 6px;background:#F59E0B;color:white;border-radius:99px;font-size:0.6rem;font-weight:700">🎭 DEMO</span>',
};

// ── DOM helpers ────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

function show(el) { if (el) el.hidden = false; }
function hide(el) { if (el) el.hidden = true; }
function setText(id, val) { const el = $(id); if (el) el.textContent = val; }

function timeAgo(date) {
  const secs = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)}h ago`;
}

function formatTime(dateOrString) {
  return new Date(dateOrString).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeTime(date) {
  if (!date) return '—';
  const d = new Date(date);
  const secs = Math.round((Date.now() - d.getTime()) / 1000);
  if (secs < 60) return 'Just now';
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

function clampNum(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ── Theme management ───────────────────────────────────────
function applyTheme(theme) {
  const nextTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', nextTheme);

  const icon = $('theme-icon');
  if (icon) {
    icon.setAttribute('data-lucide', nextTheme === 'dark' ? 'sun' : 'moon');
    if (window.lucide && typeof window.lucide.createIcons === 'function' && icon.parentNode) {
      window.lucide.createIcons({ root: icon.parentNode });
    } else if (window.lucide) {
      refreshIcons();
    }
  }

  const themeBtn = $('theme-toggle');
  if (themeBtn) {
    const label = nextTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    themeBtn.title = label;
    themeBtn.setAttribute('aria-label', label);
  }

  const darkToggle = $('dark-toggle');
  if (darkToggle) {
    darkToggle.checked = (nextTheme === 'dark');
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', nextTheme === 'dark' ? '#141416' : '#F0F6FF');
  }

  localStorage.setItem('wiq-theme', nextTheme);
  state.theme = nextTheme;
  if (state.aiPrediction) {
    renderMainTempChart(state.aiPrediction);
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || state.theme;
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

function getActiveCoordinates() {
  if (state.autoLocation && state.userLocation && state.userLocation.lat != null && state.userLocation.lng != null) {
    return state.userLocation;
  }
  const loc = state.iotData?.location;
  if (loc && loc.lat != null && loc.lng != null) {
    return {
      lat: Number(loc.lat),
      lng: Number(loc.lng),
      city: loc.city || 'Barrackpore',
      state: loc.state || 'West Bengal',
      country: loc.country || 'India',
    };
  }
  return { lat: 22.7383, lng: 88.4797, city: 'Barrackpore', state: 'West Bengal', country: 'India' };
}

function requestBrowserLocation() {
  return new Promise(resolve => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        const loc = {
          lat: +pos.coords.latitude.toFixed(4),
          lng: +pos.coords.longitude.toFixed(4),
          city: 'Current Location',
          state: `${pos.coords.latitude.toFixed(2)}°N, ${pos.coords.longitude.toFixed(2)}°E`,
          country: 'Browser GPS',
        };
        state.userLocation = loc;
        saveUIPrefs({ userLocation: loc });
        if (state.iotData) {
          renderLocation(getActiveCoordinates());
          updateSunMoonWidget(state.iotData);
          if (state.currentPage === 'map') renderMapPage();
        }
        resolve(loc);
      },
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 }
    );
  });
}

// ── Dynamic weather background ─────────────────────────────
function updateWeatherBackground(condition) {
  const bg = $('weather-bg');
  if (!bg) return;
  bg.innerHTML = '';
  bg.className = 'weather-bg';

  const { lat, lng: lon } = getActiveCoordinates();
  const pos = calculateSolarPosition(new Date(), lat, lon);
  const isNight = pos.elevation < -0.833;

  if (isNight) {
    bg.classList.add('night');
    return;
  }

  if (condition === 'sunny' || condition === 'partly_cloudy') {
    bg.classList.add('sunny');
  }

  if (condition === 'cloudy' || condition === 'overcast') {
    for (let i = 0; i < 3; i++) {
      const el = document.createElement('div');
      el.className = 'cloud-element';
      const size = 100 + Math.random() * 200;
      el.style.cssText = `
        width:${size}px; height:${size * 0.4}px;
        top:${10 + Math.random() * 30}%;
        left:-${size}px;
        animation-duration:${30 + Math.random() * 30}s;
        animation-delay:${-Math.random() * 20}s;`;
      bg.appendChild(el);
    }
  }

  if (condition === 'rainy' || condition === 'heavy_rain' || condition === 'drizzle' || condition === 'thunderstorm') {
    // Respect reduced motion
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const count = condition === 'drizzle' ? 15 : 30;
    for (let i = 0; i < count; i++) {
      const drop = document.createElement('div');
      drop.className = 'rain-drop';
      drop.style.cssText = `
        left:${Math.random() * 100}%;
        height:${8 + Math.random() * 12}px;
        animation-duration:${0.6 + Math.random() * 0.8}s;
        animation-delay:${-Math.random() * 2}s;
        opacity:${0.3 + Math.random() * 0.4};`;
      bg.appendChild(drop);
    }
  }
}

// ── Last Updated chip ──────────────────────────────────────
function updateLastUpdatedChip() {
  const chip = $('last-updated-chip');
  const text = $('last-updated-text');
  const sideSync = $('sidebar-sync-time');
  const rel = state.iotData?.lastUpdate ? formatRelativeTime(state.iotData.lastUpdate) : 'Just now';
  if (sideSync) sideSync.textContent = rel;
  if (!chip || !text) return;
  chip.style.display = '';
  if (state.iotData?.lastUpdate) {
    text.textContent = rel;
  }
}

// ── Page navigation ────────────────────────────────────────
function navigateTo(page) {
  if (page === 'ai') page = 'forecast';
  state.currentPage = page;

  $$('.page').forEach(p => p.classList.remove('active'));
  const target = $(`page-${page}`);
  if (target) target.classList.add('active');

  $$('.nav-item[data-page]').forEach(item => {
    item.classList.toggle('active', item.dataset.page === page);
  });

  $$('.mobile-nav-item[data-page]').forEach(item => {
    item.classList.toggle('active', item.dataset.page === page);
  });

  // Page-specific renders
  if (page === 'dashboard') {
    updateSunMoonWidget(state.iotData);
    if (state.iotData) renderBentoLiveConditions(state.iotData);
    if (state.aiPrediction) {
      renderMainTempChart(state.aiPrediction);
      renderBentoHourly(state.aiPrediction);
      renderBentoDaily(state.aiPrediction);
    }
    renderRecentSearches();
  }
  if (page === 'sensors') renderSensorsPage();
  if (page === 'forecast') renderForecastPage();
  if (page === 'intelligence') renderIntelligencePage();
  if (page === 'analytics') renderAnalyticsPage();
  if (page === 'map') renderMapPage();
  if (page === 'saved') renderSavedLocations();
  if (page === 'settings') renderSettings();

  const content = $('page-content');
  if (content) content.scrollTop = 0;
  refreshIcons();
}

// ── IoT Status rendering ───────────────────────────────────
function renderIoTStatus(data) {
  const bar = $('iot-status-bar');
  const dot = $('iot-dot');
  const text = $('iot-status-text');
  const time = $('iot-update-time');
  if (!bar) return;

  const statusMap = {
    connected: { dotClass: 'connected', label: 'IoT Connected', barClass: '' },
    syncing: { dotClass: 'syncing', label: 'Syncing…', barClass: 'syncing' },
    offline: { dotClass: 'offline', label: 'Device Offline', barClass: 'offline' },
    error: { dotClass: 'error', label: 'Sensor Error', barClass: 'error' },
  };

  const s = statusMap[data.status] || statusMap.connected;
  dot.className = `iot-dot ${s.dotClass}`;
  text.textContent = s.label;
  bar.className = `iot-status-bar ${s.barClass}`;
  time.textContent = data.lastUpdate ? timeAgo(data.lastUpdate) : '';
}

// ── Location rendering ─────────────────────────────────────
function renderLocation(loc) {
  const active = loc || getActiveCoordinates();
  setText('location-city', active.city || 'Barrackpore');
  setText('location-detail', [active.state, active.country].filter(Boolean).join(', '));
  const dateEl = $('topbar-date');
  if (dateEl) {
    dateEl.textContent = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }
}

// ── Matte Bento Weather Icons & Dashboard Helpers ──────────
function getBentoWeatherSvg(condition, isNight = false, small = false) {
  const cls = small ? 'bento-wx-icon bento-wx-icon-sm' : 'bento-wx-icon';
  const cond = String(condition || '').toLowerCase();

  if (cond.includes('thunder') || cond.includes('storm')) {
    return `<svg class="${cls}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M9 20h13a4.5 4.5 0 0 0 .8-8.9A6 6 0 0 0 11 9.5a5 5 0 0 0-2 10.5Z" fill="#7C8088"/>
      <path d="M16 18l-2.5 5h3L14.5 28l4.5-6h-3l2-4Z" fill="#FBBF24"/>
    </svg>`;
  }
  if (cond.includes('rain') || cond.includes('drizzle') || cond.includes('shower')) {
    return `<svg class="${cls}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M8.5 19.5h13.5a4.5 4.5 0 0 0 .7-8.9A6 6 0 0 0 11 9a5 5 0 0 0-2.5 10.5Z" fill="#9CA3AF"/>
      <line x1="12" y1="22" x2="10.5" y2="26.5" stroke="#38BDF8" stroke-width="2" stroke-linecap="round"/>
      <line x1="16.5" y1="22" x2="15" y2="26.5" stroke="#38BDF8" stroke-width="2" stroke-linecap="round"/>
      <line x1="21" y1="22" x2="19.5" y2="26.5" stroke="#38BDF8" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
  }
  if (isNight && (cond === 'sunny' || cond === 'clear' || cond === 'partly_cloudy')) {
    return `<svg class="${cls}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M21.5 19.5A8 8 0 0 1 12.5 10.5a8 8 0 1 0 9 9Z" fill="#E5E7EB"/>
    </svg>`;
  }
  if (cond === 'sunny' || cond === 'clear') {
    return `<svg class="${cls}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="5.5" fill="#F59E0B"/>
      <path d="M16 5v3M16 24v3M5 16h3M24 16h3M8.2 8.2l2.1 2.1M21.7 21.7l2.1 2.1M23.8 8.2l-2.1 2.1M10.3 21.7l-2.1 2.1" stroke="#F59E0B" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
  }
  if (cond === 'partly_cloudy') {
    return `<svg class="${cls}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="20.5" cy="12" r="4.5" fill="#F59E0B"/>
      <path d="M9 23h13a4.2 4.2 0 0 0 .6-8.3 5.5 5.5 0 0 0-10.7-1.2A4.6 4.6 0 0 0 9 23Z" fill="#D1D5DB"/>
    </svg>`;
  }
  return `<svg class="${cls}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M8.5 22.5h14a4.5 4.5 0 0 0 .7-8.9A6 6 0 0 0 11.5 12a5 5 0 0 0-3 10.5Z" fill="#9CA3AF"/>
  </svg>`;
}

function formatHourShort12(hour24) {
  const h = ((Number(hour24) % 24) + 24) % 24;
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h > 12 ? `${h - 12} PM` : `${h} AM`;
}

function getShortDayName(dayLabel, idx) {
  if (idx === 0) {
    return new Date().toLocaleDateString('en-US', { weekday: 'short' });
  }
  const map = { Today: null, Tomorrow: null };
  if (dayLabel && !Object.prototype.hasOwnProperty.call(map, dayLabel)) {
    return String(dayLabel).slice(0, 3);
  }
  const d = new Date();
  d.setDate(d.getDate() + idx);
  return d.toLocaleDateString('en-US', { weekday: 'short' });
}

function renderBentoHourly(aiData) {
  const row = $('bento-hourly-row');
  if (!row) return;
  const hourly = (aiData?.hourly && aiData.hourly.length > 0)
    ? aiData.hourly
    : (window.MockData ? MockData.getAIPrediction().hourly : []);
  const slots = hourly.slice(0, 8);

  row.innerHTML = slots.map((h, i) => {
    const label = (i === 0 || h.isNow) ? 'Now' : formatHourShort12(h.hour != null ? h.hour : parseInt(h.time, 10));
    const hrNum = h.hour != null ? h.hour : parseInt(h.time, 10);
    const isNight = hrNum >= 19 || hrNum < 6;
    const rainPct = h.rainProbability != null ? Math.round(h.rainProbability) : 0;
    const showRain = rainPct >= 25 || (h.condition || '').includes('rain') || (h.condition || '').includes('storm');
    return `
      <div class="bento-hour-slot ${i === 0 ? 'now' : ''}" role="listitem">
        <span class="bhs-time">${label}</span>
        <div class="bhs-icon-wrap">
          ${getBentoWeatherSvg(h.condition, isNight, true)}
          ${showRain ? `<span class="bhs-rain">${rainPct}%</span>` : ''}
        </div>
        <span class="bhs-temp">${Math.round(h.temperature)}°</span>
      </div>`;
  }).join('');
}

function renderBentoDaily(aiData) {
  const row = $('bento-daily-row');
  if (!row) return;
  const daily = (aiData?.daily && aiData.daily.length > 0)
    ? aiData.daily
    : (window.MockData ? MockData.getAIPrediction().daily : []);
  const days = daily.slice(0, 7);
  if (state.selectedBentoDay >= days.length) state.selectedBentoDay = 0;

  row.innerHTML = days.map((d, i) => {
    const shortName = getShortDayName(d.day, i);
    const rainPct = d.rainProbability != null ? Math.round(d.rainProbability) : 0;
    const showRain = rainPct >= 30 || (d.condition || '').includes('rain') || (d.condition || '').includes('storm');
    return `
      <div class="bento-day-tile ${i === state.selectedBentoDay ? 'active' : ''}" data-day-idx="${i}" role="listitem" tabindex="0">
        <span class="bdt-day">${shortName}</span>
        <div class="bdt-icon-wrap">
          ${getBentoWeatherSvg(d.condition, false, false)}
          ${showRain ? `<span class="bdt-rain">${rainPct}%</span>` : ''}
        </div>
        <div class="bdt-temps">
          <span class="bdt-high">${Math.round(d.high)}°</span>
          <span class="bdt-low">${Math.round(d.low)}°</span>
        </div>
      </div>`;
  }).join('');

  row.querySelectorAll('.bento-day-tile').forEach(tile => {
    const selectDay = () => {
      const idx = Number(tile.dataset.dayIdx || 0);
      state.selectedBentoDay = idx;
      row.querySelectorAll('.bento-day-tile').forEach(t => t.classList.toggle('active', Number(t.dataset.dayIdx) === idx));
      const picked = days[idx];
      const blurb = $('hero-ai-blurb');
      if (blurb && picked) {
        blurb.textContent = `${getShortDayName(picked.day, idx)}: ${getWeatherLabel(picked.condition)} — High ${Math.round(picked.high)}° / Low ${Math.round(picked.low)}°, ${picked.rainProbability ?? 0}% rain chance. Tap for full 7-day breakdown.`;
      }
    };
    tile.addEventListener('click', selectDay);
    tile.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') selectDay(); });
  });
}

function renderBentoLiveConditions(data) {
  const c = data?.current || {};
  const hist = Array.isArray(data?.history) ? data.history : [];

  // Trend pill (% delta from history)
  const temps = hist.map(h => h.temperature).filter(v => v != null && Number.isFinite(Number(v)));
  let deltaPct = 0;
  if (temps.length >= 2 && Math.abs(temps[0]) > 0.1) {
    deltaPct = ((temps[temps.length - 1] - temps[0]) / Math.abs(temps[0])) * 100;
  }
  const arrow = deltaPct >= 0 ? '↑' : '↓';
  setText('lc-trend-pill', `${arrow} ${Math.abs(deltaPct).toFixed(1)}%`);

  // Severity badge from live AQI + rain/heat risk
  const badge = $('lc-status-badge');
  if (badge) {
    const aqi = Number(c.aqi || 0);
    let label = 'Normal';
    let cls = 'good';
    if (aqi > 150 || (c.rain && Number(c.humidity || 0) > 90) || Number(c.temperature || 0) >= 39) {
      label = 'Dangerous';
      cls = 'dangerous';
    } else if (aqi > 100 || c.rain || Number(c.temperature || 0) >= 35) {
      label = 'Moderate';
      cls = 'moderate';
    }
    badge.textContent = label;
    badge.className = `lc-status-pill ${cls}`;
  }

  // Smooth multi-color curve chart
  const curveWrap = $('lc-curve-chart');
  if (curveWrap && window.Charts && typeof Charts.bentoConditionCurve === 'function') {
    const curveVals = temps.length >= 3
      ? temps.slice(-10)
      : (state.aiPrediction?.hourly?.slice(0, 8).map(h => h.temperature) || [23, 24.5, 26, 25.1, 24.4, 25.8, 27.2]);
    const curveLabels = hist.slice(-10).map(h => formatTime(h.timestamp));
    const cw = Math.max(240, (curveWrap.clientWidth || 320));
    curveWrap.innerHTML = Charts.bentoConditionCurve(curveVals, curveLabels, { w: cw, h: 92 });
  }
}

function renderWindMapCard(data) {
  const c = data?.current || {};
  const spdEl = $('wind-map-speed');
  const dirEl = $('wind-map-dir');
  if (spdEl) spdEl.textContent = c.windSpeed != null ? `${Math.round(c.windSpeed)} km/h` : 'Calm (0 km/h)';
  if (dirEl) dirEl.textContent = c.windDirection || 'Northwest';
}

// ── Current weather card ───────────────────────────────────
function renderCurrentWeather(data) {
  hide($('cw-skeleton'));
  hide($('cw-error'));
  show($('cw-content'));

  const c = data.current;
  setText('cw-condition', getWeatherLabel(c.condition));
  setText('cw-icon', getWeatherIcon(c.condition));
  setText('cw-temp', Math.round(c.temperature));
  setText('cw-feels', `${Math.round(c.feelsLike)}°C`);
  setText('cw-humidity', `${c.humidity != null ? Math.round(c.humidity) : '--'}%`);
  setText('cw-wind', c.windSpeed != null ? `${Math.round(c.windSpeed)} km/h` : 'Calm');
  setText('cw-vis', `${c.visibility ?? '--'} km`);
  setText('cw-pressure', c.pressure != null ? `${(Number(c.pressure) / 10).toFixed(1)} kPa` : '--');

  const subEl = $('cw-subcondition');
  if (subEl) {
    const extra = c.rain ? 'rain showers detected' : (c.sunlight === 'Bright' ? 'bright daylight' : 'partly cloudy');
    subEl.textContent = `with ${extra} · Feels like ${Math.round(c.feelsLike ?? c.temperature)}°`;
  }

  const todayForecast = state.aiPrediction?.daily?.[0];
  const histTemps = (data.history || []).map(h => h.temperature).filter(v => v != null);
  const hiVal = c.highTemp ?? todayForecast?.high ?? (histTemps.length ? Math.max(...histTemps) : Math.round(c.temperature + 3));
  const loVal = c.lowTemp ?? todayForecast?.low ?? (histTemps.length ? Math.min(...histTemps) : Math.round(c.temperature - 4));
  setText('cw-high', `${Math.round(hiVal)}°`);
  setText('cw-low', `${Math.round(loVal)}°`);

  renderWindMapCard(data);
  renderBentoLiveConditions(data);
  const heroBlurb = $('hero-ai-blurb');
  if (heroBlurb && state.aiPrediction?.summary) {
    heroBlurb.textContent = state.aiPrediction.summary;
  }

  // NEW: Conditions summary grid (5 extra parameters)
  const sumEl = $('conditions-summary');
  if (sumEl) {
    const items = [
      { icon: renderMeasureIcon('temperature', '', 'sm'), label: 'Temp', value: `${c.temperature}°C`, source: 'IoT' },
      { icon: renderMeasureIcon('humidity', '', 'sm'), label: 'Humidity', value: `${c.humidity}%`, source: 'IoT' },
      { icon: renderMeasureIcon('aqi', '', 'sm'), label: 'AQI', value: `${c.aqi}`, source: 'IoT' },
      { icon: renderMeasureIcon('uvIndex', '', 'sm'), label: 'UV', value: `${c.uvIndex}`, source: 'IoT' },
      { icon: renderMeasureIcon('pressure', '', 'sm'), label: 'Pressure', value: `${c.pressure} hPa`, source: 'IoT' },
      { icon: renderMeasureIcon('windSpeed', '', 'sm'), label: 'Wind', value: `${c.windSpeed} km/h`, source: 'IoT' },
      { icon: renderMeasureIcon('rain', '', 'sm'), label: 'Rain %', value: `${c.rainProbability || 0}%`, source: 'AI' },
      { icon: renderMeasureIcon('visibility', '', 'sm'), label: 'Visibility', value: `${c.visibility} km`, source: 'IoT' },
      { icon: renderMeasureIcon('dewPoint', '', 'sm'), label: 'Dew Point', value: `${c.dewPoint || '—'}°C`, source: 'IoT' },
      { icon: '⬆️', label: 'Trend', value: c.pressureTrend || '—', source: 'IoT' },
    ];
    sumEl.innerHTML = items.slice(0, 5).map(it => `
      <div class="cs-item">
        <div class="cs-icon">${it.icon}</div>
        <div class="cs-value">${it.value}</div>
        <div class="cs-label">${it.label}</div>
        <div class="cs-source">${it.source}</div>
      </div>`).join('');
  }

  // Dynamic update for AQI card
  const aqiCard = $('aqi-card');
  if (aqiCard) {
    const aqiVal = $('aqi-val') || aqiCard.querySelector('.wh-temp');
    if (aqiVal) aqiVal.textContent = Math.round(c.aqi);

    const aqiLabel = $('aqi-label') || aqiCard.querySelector('.wh-condition');
    const aqiInfo = c.aqiInfo || (window.aqiCategory ? window.aqiCategory(c.aqi) : { label: 'Moderate' });
    if (aqiLabel) aqiLabel.textContent = aqiInfo.label;

    const fill = $('aqi-bar-fill') || aqiCard.querySelector('.aqi-bar-fill');
    const thumb = $('aqi-bar-thumb') || aqiCard.querySelector('.aqi-bar-thumb');
    const pct = Math.min(100, Math.max(10, Math.round((c.aqi / 300) * 100)));
    if (fill) fill.style.width = `${pct}%`;
    if (thumb) {
      thumb.style.left = `${pct}%`;
      thumb.textContent = aqiInfo.label;
    }
  }

  // Dynamic update for hardware Rain and Sunlight sensor chips
  const rainEl = $('cw-rain');
  if (rainEl) {
    rainEl.textContent = c.rainStatus || (c.rain ? 'Raining' : 'No Rain');
    rainEl.style.color = c.rain ? '#38BDF8' : '';
  }
  const sunEl = $('cw-sunlight');
  if (sunEl) {
    sunEl.textContent = c.sunlight || 'Dark';
    sunEl.style.color = (c.sunlight === 'Bright') ? '#FBBF24' : '';
  }

  // Dynamic update for UVI card
  const uviVal = $('uvi-val');
  if (uviVal) uviVal.textContent = `${c.uvIndex || 0} UVI`;
  const uviBadge = $('uvi-badge');
  if (uviBadge) {
    const uvInfo = c.uvInfo || (window.uvCategory ? window.uvCategory(c.uvIndex || 0) : { label: 'Low', color: '#10B981' });
    uviBadge.textContent = uvInfo.label || 'Low';
    if (uvInfo.color) uviBadge.style.background = uvInfo.color;
  }
  const uviDesc = $('uvi-desc');
  if (uviDesc) {
    uviDesc.textContent = (c.uvIndex <= 2) ? 'Low risk from UV rays' : (c.uvIndex <= 5 ? 'Moderate risk from UV rays' : 'High UV exposure — wear sunscreen');
  }

  renderIoTStatus(data);
  renderLocation(getActiveCoordinates());
  updateWeatherBackground(c.condition);
  updateWeatherCardAnimation(c.condition);
  updateAqiCardImage(c.aqi);
  updateSunMoonWidget(data);
  if (state.aiPrediction?.tomorrow) {
    updateTomorrowCard(state.aiPrediction.tomorrow);
  } else if (data.daily && data.daily.length > 1) {
    updateTomorrowCard(data.daily[1]);
  }
  updateLastUpdatedChip();
}

function renderCurrentWeatherError() {
  hide($('cw-skeleton'));
  hide($('cw-content'));
  show($('cw-error'));
}

// ── Weather Score ──────────────────────────────────────────
async function renderWeatherScore(iotData) {
  const wrap = $('weather-score-content');
  if (!wrap || !iotData?.current) return;

  try {
    const score = await API.getWeatherScore(iotData.current);
    state.weatherScore = score;

    const ringColor = score.color;
    const ring = Charts.scoreRing(score.score, { size: 110, color: ringColor, sublabel: score.label });

    wrap.innerHTML = `
      <div class="weather-score-card">
        <div class="ws-ring-wrap">
          ${ring}
          <div class="ws-label-main" style="color:${ringColor}">${score.label}</div>
        </div>
        <div class="ws-right">
          <div class="ws-factors">
            ${score.factors.map(f => {
      const barColor = f.value >= 70 ? '#10B981' : f.value >= 50 ? '#3B82F6' : f.value >= 30 ? '#F59E0B' : '#EF4444';
      return `
              <div class="ws-factor">
                <div class="ws-factor-name">${renderMeasureIcon(f.name, f.icon, 'xs')} ${f.name}</div>
                <div>${Charts.scoreBar(f.value, 100, { color: barColor, w: 80, h: 6 })}</div>
                <div class="ws-factor-val">${f.detail}</div>
              </div>`;
    }).join('')}
          </div>
          <div class="ws-explanation">${score.explanation}</div>
        </div>
      </div>`;
  } catch (e) {
    wrap.innerHTML = '<p style="color:var(--text-3);font-size:0.875rem">Weather score unavailable.</p>';
  }
}

// ── Activity Scores ────────────────────────────────────────
async function renderActivityScores(iotData) {
  const grid = $('activity-grid');
  if (!grid || !iotData?.current) return;

  const scores = MockData.getActivityScores(iotData.current);
  state.activityScores = scores;

  grid.innerHTML = scores.map(a => {
    const cls = a.score >= 80 ? 'score-excellent' : a.score >= 60 ? 'score-good' : a.score >= 40 ? 'score-fair' : 'score-poor';
    const barColor = a.score >= 80 ? '#10B981' : a.score >= 60 ? '#3B82F6' : a.score >= 40 ? '#F59E0B' : '#EF4444';
    return `
      <div class="activity-card">
        <div class="activity-icon">${a.icon}</div>
        <div class="activity-name">${a.label}</div>
        <div class="activity-score ${cls}">${a.score}</div>
        <div class="activity-bar-wrap">
          ${Charts.scoreBar(a.score, 100, { color: barColor, w: 90, h: 5 })}
        </div>
      </div>`;
  }).join('');
}

// ── Weather Timeline ───────────────────────────────────────
function renderWeatherTimeline(aiPrediction) {
  const container = $('weather-timeline');
  if (!container || !aiPrediction?.hourly) return;

  const timeline = MockData.getWeatherTimeline(aiPrediction.hourly);
  container.innerHTML = timeline.map(h => `
    <div class="timeline-item ${h.isNow ? 'now' : ''}" role="listitem">
      <div class="timeline-label">${h.isNow ? 'NOW' : '+' + (timeline.indexOf(h)) + 'h'}</div>
      <div class="timeline-icon">${getWeatherIcon(h.condition)}</div>
      <div class="timeline-temp">${h.temperature}°C</div>
      <div class="timeline-rain">${renderMeasureIcon('rain', '', 'xs')} ${h.rainProbability}%</div>
      <div class="timeline-wind">${h.windSpeed} km/h</div>
    </div>`).join('');
}

function calculateSolarPosition(date, lat, lon) {
  const t = date.getTime() / 1000;
  const n = (t / 86400.0) - 10957.5;
  const L = (280.460 + 0.9856474 * n) % 360.0;
  const g = (357.528 + 0.9856003 * n) % 360.0;
  const lambda_ = L + 1.915 * Math.sin(g * Math.PI / 180) + 0.020 * Math.sin(2 * g * Math.PI / 180);
  const epsilon = 23.439 - 0.0000004 * n;
  const delta = Math.asin(Math.sin(epsilon * Math.PI / 180) * Math.sin(lambda_ * Math.PI / 180));
  let alpha = Math.atan2(Math.cos(epsilon * Math.PI / 180) * Math.sin(lambda_ * Math.PI / 180), Math.cos(lambda_ * Math.PI / 180)) * 180 / Math.PI;
  alpha = alpha % 360.0;
  if (alpha < 0) alpha += 360;
  let GMST = (280.46061837 + 360.98564736629 * n) % 360.0;
  if (GMST < 0) GMST += 360;
  let LST = (GMST + lon) % 360.0;
  if (LST < 0) LST += 360;
  let H = (LST - alpha) % 360.0;
  if (H > 180.0) H -= 360.0;
  else if (H < -180.0) H += 360.0;
  const lat_rad = lat * Math.PI / 180.0;
  const H_rad = H * Math.PI / 180.0;
  const el_rad = Math.asin(Math.sin(lat_rad) * Math.sin(delta) + Math.cos(lat_rad) * Math.cos(delta) * Math.cos(H_rad));
  const elevation = el_rad * 180 / Math.PI;
  const az_rad = Math.atan2(Math.sin(H_rad), Math.cos(H_rad) * Math.sin(lat_rad) - Math.tan(delta) * Math.cos(lat_rad));
  let azimuth = (az_rad * 180 / Math.PI) + 180.0;
  if (azimuth >= 360) azimuth -= 360;
  if (azimuth < 0) azimuth += 360;
  return { azimuth, elevation };
}

function calculateMoonPosition(date, lat, lon) {
  const t = date.getTime() / 1000;
  const n = (t / 86400.0) - 10957.5;
  
  const L = (218.316 + 13.176396 * n) % 360.0;
  const M = (134.963 + 13.064993 * n) % 360.0;
  const F = (93.272 + 13.229350 * n) % 360.0;
  
  const l = L + 6.289 * Math.sin(M * Math.PI / 180.0);
  const b = 5.128 * Math.sin(F * Math.PI / 180.0);
  
  const epsilon = 23.439 - 0.0000004 * n;
  
  const l_rad = l * Math.PI / 180.0;
  const b_rad = b * Math.PI / 180.0;
  const e_rad = epsilon * Math.PI / 180.0;
  
  const ra_y = Math.sin(l_rad) * Math.cos(e_rad) - Math.tan(b_rad) * Math.sin(e_rad);
  const ra_x = Math.cos(l_rad);
  
  let alpha = Math.atan2(ra_y, ra_x) * 180.0 / Math.PI;
  alpha = alpha % 360.0;
  if (alpha < 0) alpha += 360.0;
  
  const decl = Math.asin(Math.sin(b_rad) * Math.cos(e_rad) + Math.cos(b_rad) * Math.sin(e_rad) * Math.sin(l_rad));
  
  let GMST = (280.46061837 + 360.98564736629 * n) % 360.0;
  if (GMST < 0) GMST += 360.0;
  let LST = (GMST + lon) % 360.0;
  if (LST < 0) LST += 360.0;
  
  let H = (LST - alpha) % 360.0;
  if (H > 180.0) H -= 360.0;
  else if (H < -180.0) H += 360.0;
  
  const lat_rad = lat * Math.PI / 180.0;
  const H_rad = H * Math.PI / 180.0;
  
  const el_rad = Math.asin(Math.sin(lat_rad) * Math.sin(decl) + Math.cos(lat_rad) * Math.cos(decl) * Math.cos(H_rad));
  const elevation = el_rad * 180.0 / Math.PI;
  
  const az_rad = Math.atan2(Math.sin(H_rad), Math.cos(H_rad) * Math.sin(lat_rad) - Math.tan(decl) * Math.cos(lat_rad));
  let azimuth = (az_rad * 180.0 / Math.PI) + 180.0;
  if (azimuth >= 360.0) azimuth -= 360.0;
  if (azimuth < 0) azimuth += 360.0;
  
  return { azimuth, elevation };
}

function compassDirection(azimuth) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const norm = ((Number(azimuth || 0) % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8];
}

function formatClock12(dateObj) {
  if (!dateObj || Number.isNaN(dateObj.getTime())) return '—';
  return dateObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function getSolarSunTimes(date, lat, lon) {
  const startOfYear = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date - startOfYear) / 86400000);
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (date.getHours() - 12) / 24);
  const eot = 229.18 * (
    0.000075 +
    0.001868 * Math.cos(gamma) -
    0.032077 * Math.sin(gamma) -
    0.014615 * Math.cos(2 * gamma) -
    0.040849 * Math.sin(2 * gamma)
  );
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latRad = (lat * Math.PI) / 180;
  const zenithRad = (90.833 * Math.PI) / 180;
  const cosHa = clampNum(
    (Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(decl))) - Math.tan(latRad) * Math.tan(decl),
    -1,
    1
  );
  const haDeg = (Math.acos(cosHa) * 180) / Math.PI;
  const tzOffsetMin = -date.getTimezoneOffset();
  const solarNoonMin = 720 - 4 * lon - eot + tzOffsetMin;
  const sunriseMin = solarNoonMin - haDeg * 4;
  const sunsetMin = solarNoonMin + haDeg * 4;
  const dayLenMin = Math.max(0, Math.round(sunsetMin - sunriseMin));

  const dayMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const sunriseDate = new Date(dayMidnight.getTime() + sunriseMin * 60000);
  const sunsetDate = new Date(dayMidnight.getTime() + sunsetMin * 60000);
  const solarNoonDate = new Date(dayMidnight.getTime() + solarNoonMin * 60000);

  return {
    sunriseDate,
    sunsetDate,
    solarNoonDate,
    sunriseStr: formatClock12(sunriseDate),
    sunsetStr: formatClock12(sunsetDate),
    solarNoonStr: formatClock12(solarNoonDate),
    dayLengthStr: `${Math.floor(dayLenMin / 60)}h ${dayLenMin % 60}m`,
  };
}

function getLunarCycleInfo(date, sunriseDate, sunsetDate) {
  const synodicDays = 29.53058867;
  const refNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const daysSinceRef = (date.getTime() - refNewMoonMs) / 86400000;
  const ageDays = ((daysSinceRef % synodicDays) + synodicDays) % synodicDays;
  const phaseFrac = ageDays / synodicDays;
  const illuminationPct = Math.round(((1 - Math.cos(phaseFrac * 2 * Math.PI)) / 2) * 100);

  let phaseName = 'New Moon';
  if (ageDays >= 1.84 && ageDays < 5.54) phaseName = 'Waxing Crescent';
  else if (ageDays < 9.23) phaseName = 'First Quarter';
  else if (ageDays < 12.92) phaseName = 'Waxing Gibbous';
  else if (ageDays < 16.61) phaseName = 'Full Moon';
  else if (ageDays < 20.30) phaseName = 'Waning Gibbous';
  else if (ageDays < 23.99) phaseName = 'Last Quarter';
  else if (ageDays < 27.69) phaseName = 'Waning Crescent';

  // Moon rises/sets ~50 minutes later per lunar day relative to solar cycle
  const shiftMs = phaseFrac * 86400000;
  const moonriseDate = new Date(sunriseDate.getTime() + shiftMs);
  const moonsetDate = new Date(sunsetDate.getTime() + shiftMs);

  return {
    ageDays: +ageDays.toFixed(1),
    illuminationPct,
    phaseName,
    moonriseStr: formatClock12(moonriseDate),
    moonsetStr: formatClock12(moonsetDate),
  };
}

function getCelestialMetrics(date = new Date(), lat = 22.7383, lon = 88.4797) {
  const solarPos = calculateSolarPosition(date, lat, lon);
  const moonPos = calculateMoonPosition(date, lat, lon);
  const sunTimes = getSolarSunTimes(date, lat, lon);
  const lunar = getLunarCycleInfo(date, sunTimes.sunriseDate, sunTimes.sunsetDate);
  return {
    solarPos,
    moonPos,
    sunDir: compassDirection(solarPos.azimuth),
    moonDir: compassDirection(moonPos.azimuth),
    isDay: solarPos.elevation >= -0.833,
    ...sunTimes,
    ...lunar,
  };
}

function positionOnHorizonArc(progress01) {
  const t = clampNum(progress01, 0.04, 0.96);
  const theta = Math.PI * (1 - t);
  return {
    cx: +(50 + 45 * Math.cos(theta)).toFixed(1),
    cy: +(45 - 45 * Math.sin(theta)).toFixed(1),
  };
}

function updateSunMoonWidget(iotData = state.iotData) {
  const sunCard = $('sun-position-card');
  const moonCard = $('moon-position-card');
  if (!sunCard || !moonCard) return;

  const coords = getActiveCoordinates();
  const now = new Date();
  const metrics = getCelestialMetrics(now, coords.lat, coords.lng);

  setText('sun-moon-updated', `Updated ${formatTime(now)} · ${coords.city}`);

  setText('sun-azimuth', `${metrics.solarPos.azimuth.toFixed(1)}°`);
  setText('sun-direction', metrics.sunDir);
  setText('sun-elevation', `${metrics.solarPos.elevation.toFixed(1)}°`);
  setText('sun-horizon-badge', metrics.solarPos.elevation >= -0.833 ? 'Above Horizon' : 'Below Horizon');

  const spanMs = Math.max(1, metrics.sunsetDate - metrics.sunriseDate);
  const dayProg = metrics.isDay
    ? (now - metrics.sunriseDate) / spanMs
    : (metrics.solarPos.azimuth - 90) / 180;
  const sunArc = positionOnHorizonArc(dayProg);
  const sunGlow = $('sun-arc-glow');
  const sunDot = $('sun-arc-dot');
  if (sunGlow) { sunGlow.setAttribute('cx', sunArc.cx); sunGlow.setAttribute('cy', sunArc.cy); }
  if (sunDot) { sunDot.setAttribute('cx', sunArc.cx); sunDot.setAttribute('cy', sunArc.cy); }

  setText('moon-azimuth', `${metrics.moonPos.azimuth.toFixed(1)}°`);
  setText('moon-direction', metrics.moonDir);
  setText('moon-elevation', `${metrics.moonPos.elevation.toFixed(1)}°`);
  setText('moon-horizon-badge', metrics.moonPos.elevation >= 0 ? 'Above Horizon' : 'Below Horizon');

  const moonProg = (metrics.moonPos.azimuth - 90) / 180;
  const moonArc = positionOnHorizonArc(Number.isFinite(moonProg) ? moonProg : 0.5);
  const moonGlow = $('moon-arc-glow');
  const moonDot = $('moon-arc-dot');
  if (moonGlow) { moonGlow.setAttribute('cx', moonArc.cx); moonGlow.setAttribute('cy', moonArc.cy); }
  if (moonDot) { moonDot.setAttribute('cx', moonArc.cx); moonDot.setAttribute('cy', moonArc.cy); }

  if (metrics.isDay) {
    sunCard.style.display = 'flex';
    moonCard.style.display = 'none';
  } else {
    sunCard.style.display = 'none';
    moonCard.style.display = 'flex';
  }
}

// ── Sunrise / Sunset ───────────────────────────────────────
function renderSunriseSunset(iotData) {
  const widget = $('sun-widget');
  if (!widget) return;
  const coords = getActiveCoordinates();
  const sun = iotData?.sunriseSunset || MockData.getSunriseSunset(coords.lat);
  
  // Temporary: calculate solar position dynamically in frontend based on IoT data timestamp (or now)
  const dt = iotData?.lastUpdate ? new Date(iotData.lastUpdate) : new Date();
  const lat = iotData?.location?.lat || 22.738318;
  const lon = iotData?.location?.lng || 88.479709;
  const pos = calculateSolarPosition(dt, lat, lon);
  const moonPos = calculateMoonPosition(dt, lat, lon);

  // Calculate arc position
  const parseTime = (str) => {
    const match = str.match(/(\d+):(\d+)(?:\s*(am|pm))?/i);
    if (!match) return 0;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const ampm = match[3] ? match[3].toLowerCase() : null;
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    return h * 60 + m;
  };
  
  const riseMins = parseTime(sun.sunrise);
  const setMins = parseTime(sun.sunset);
  const nowMins = dt.getHours() * 60 + dt.getMinutes();
  
  let progress = 0;
  if (nowMins > setMins) progress = 1;
  else if (nowMins < riseMins) progress = 0;
  else progress = (nowMins - riseMins) / (setMins - riseMins);
  
  // Calculate SVG coordinates for the sun and path
  const theta = Math.PI - (progress * Math.PI); // 180deg to 0deg
  const cx = 100 + 90 * Math.cos(theta);
  const cy = 90 - 90 * Math.sin(theta);
  
  // If progress is 0, drawing an arc with 0 length causes issues in some browsers, so handle it
  const arcPath = progress > 0 
    ? `<path d="M 10 90 A 90 90 0 0 1 ${cx.toFixed(2)} ${cy.toFixed(2)}" fill="none" stroke="var(--accent)" stroke-width="3" />` 
    : '';
    
  const sunCircle = pos.elevation >= -5 // Draw sun even if slightly below horizon for visual effect
    ? `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="6" fill="var(--accent)" stroke="white" stroke-width="2" />`
    : '';

  widget.innerHTML = `
    <div class="rw-header">
      <div>
        <h3 style="font-size:1.1rem">Sun & Moon</h3>
        <span style="font-size:0.75rem;color:var(--text-3)">Local Sensor Unit</span>
      </div>
      <div class="rw-temp" style="font-size:1.5rem;font-weight:700;color:var(--accent)">
        ${iotData?.current?.temperature || '--'}°C
      </div>
    </div>
    <div class="sun-arc-container" style="padding:20px 0;">
      <svg viewBox="0 0 200 100" width="100%">
        <path d="M 10 90 A 90 90 0 0 1 190 90" fill="none" stroke="#E2E8F0" stroke-width="2" stroke-dasharray="4 4" />
        ${arcPath}
        ${sunCircle}
        <line x1="0" y1="90" x2="200" y2="90" stroke="#E2E8F0" stroke-width="2" />
      </svg>
      <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:0.75rem;font-weight:600;">
        <div style="text-align:left;">Sunrise<br><span style="color:var(--text-3);font-weight:400">${sun.sunrise}</span></div>
        <div style="text-align:center;color:var(--text-2);font-weight:400;line-height:1.4;">
          <span style="color:var(--accent)">Sun:</span> Az ${pos.azimuth.toFixed(1)}° El ${pos.elevation.toFixed(1)}°<br>
          <span style="color:#94A3B8">Moon:</span> Az ${moonPos.azimuth.toFixed(1)}° El ${moonPos.elevation.toFixed(1)}°
        </div>
        <div style="text-align:right;">Sunset<br><span style="color:var(--text-3);font-weight:400">${sun.sunset}</span></div>
      </div>
    </div>`;
}

// ── AI Prediction card ─────────────────────────────────────
function renderAIPredictionCard(data) {
  hide($('ai-skeleton'));
  hide($('ai-error'));
  show($('ai-content'));

  setText('ai-confidence', `${data.confidence}% confidence`);
  setText('ai-summary', data.summary);

  const timeline = $('ai-timeline');
  if (!timeline) return;

  timeline.innerHTML = data.hourly.slice(0, 6).map(h => `
    <div class="ai-timeline-item ${h.isNow ? 'current-hour' : ''}" role="listitem">
      <span class="ai-time">${h.time}</span>
      <span class="ai-icon" aria-hidden="true">${getWeatherIcon(h.condition)}</span>
      <span class="ai-temp">${h.temperature}°C</span>
      <div class="ai-rain-prob">
        <i data-lucide="droplets" aria-hidden="true"></i>
        ${h.rainProbability}%
      </div>
    </div>
  `).join('');

  const predList = $('prediction-list');
  if (predList && data.daily) {
    predList.innerHTML = data.daily.slice(0, 3).map(d => `
      <div class="prediction-item card">
        <i data-lucide="${(d.condition || '').includes('rain') ? 'cloud-rain' : ((d.condition || '').includes('sun') || d.condition === 'clear' ? 'sun' : 'cloud')}" style="color:var(--accent);width:32px;height:32px"></i>
        <div style="flex:1;">
          <div style="font-size:0.75rem;color:var(--text-3)">${d.day || d.date}</div>
          <div style="font-weight:600">${getWeatherLabel(d.condition)}</div>
        </div>
        <div style="font-weight:600;color:var(--accent)">${d.high}° <span style="color:var(--text-3)">/ ${d.low}°</span></div>
      </div>
    `).join('');
  }

  refreshIcons();
}

function renderAIError() {
  hide($('ai-skeleton'));
  hide($('ai-content'));
  show($('ai-error'));
}

let currentChartMetric = 'temperature';

window.setChartMetric = function (metric) {
  currentChartMetric = metric;

  const buttons = document.querySelectorAll('.chart-filters .icon-btn');
  buttons.forEach(btn => {
    const isActive = btn.dataset.metric === metric;
    btn.classList.toggle('active', isActive);
    btn.style.background = '';
    btn.style.color = '';
  });

  const predData = state.aiPrediction || (window.MockData ? MockData.getAIPrediction() : null);
  if (predData) {
    renderMainTempChart(predData);
  }
};

function renderMainTempChart(data) {
  const container = $('main-temp-chart-container');
  if (!container) return;

  const chartData = data || state.aiPrediction || (window.MockData ? MockData.getAIPrediction() : null);
  if (!chartData || !chartData.hourly) return;

  const hourly = chartData.hourly.slice(0, 24);
  let values, color, unit;

  if (currentChartMetric === 'temperature') {
    values = hourly.map(h => h.temperature);
    color = '#FF8A00';
    unit = '°C';
  } else if (currentChartMetric === 'rain') {
    values = hourly.map(h => h.rainProbability != null ? h.rainProbability : 0);
    color = '#3B82F6';
    unit = '%';
  } else if (currentChartMetric === 'wind') {
    values = hourly.map(h => h.windSpeed != null ? h.windSpeed : 0);
    color = '#10B981';
    unit = 'km/h';
  }

  const labels = hourly.map(h => h.time);
  const containerWidth = container.clientWidth || container.parentElement?.clientWidth || 420;

  if (window.Charts && typeof Charts.areaChart === 'function') {
    container.innerHTML = Charts.areaChart(values, labels, {
      w: Math.max(280, containerWidth - 8),
      h: 150,
      color: color,
      fillFrom: color,
      unit: unit,
      showDots: true
    });
  }
}

// ── Sensor grid (dashboard) ────────────────────────────────
function getSensorValue(data, key) {
  const c = data.current || {};
  switch (key) {
    case 'temperature': return { val: c.temperature, display: c.temperature != null ? `${c.temperature}°C` : 'N/A', trend: getTrend(data.history, 'temperature') };
    case 'humidity': return { val: c.humidity, display: c.humidity != null ? `${c.humidity}%` : 'N/A', trend: getTrend(data.history, 'humidity') };
    case 'windSpeed': return { val: c.windSpeed, display: c.windSpeed != null ? `${c.windSpeed}` : 'N/A', trend: null };
    case 'rain': return { val: c.rainfallMm ?? 0, display: c.rain ? `${c.rainfallMm ?? 0} mm` : (c.rainStatus || 'No Rain'), trend: null };
    case 'aqi': return { val: c.aqi, display: c.aqi != null ? `${c.aqi}` : 'N/A', trend: getTrend(data.history, 'aqi') };
    case 'uvIndex': return { val: c.uvIndex, display: c.uvIndex != null ? `${c.uvIndex}` : 'N/A', trend: null };
    case 'pressure': return { val: c.pressure, display: c.pressure != null ? `${c.pressure}` : 'N/A', trend: c.pressureTrend };
    case 'visibility': return { val: c.visibility, display: c.visibility != null ? `${c.visibility}` : 'N/A', trend: null };
    default: return { val: null, display: '—', trend: null };
  }
}

function getTrend(history, key) {
  if (!history || history.length < 6) return null;
  const recent = history.slice(-6).map(h => h[key]).filter(v => v != null);
  if (recent.length < 2) return null;
  const diff = recent[recent.length - 1] - recent[0];
  if (diff > 0.5) return { dir: 'up', label: `↑ ${Math.abs(diff).toFixed(1)}` };
  if (diff < -0.5) return { dir: 'down', label: `↓ ${Math.abs(diff).toFixed(1)}` };
  return { dir: 'stable', label: '→ Stable' };
}

function getSensorStatus(key, val) {
  if (val == null) return { cls: 'moderate', label: 'N/A' };
  switch (key) {
    case 'aqi':
      if (val <= 50) return { cls: 'good', label: 'Good' };
      if (val <= 100) return { cls: 'moderate', label: 'Moderate' };
      if (val <= 150) return { cls: 'high', label: 'Unhealthy' };
      return { cls: 'dangerous', label: 'Hazardous' };
    case 'uvIndex':
      if (val <= 2) return { cls: 'good', label: 'Low' };
      if (val <= 5) return { cls: 'moderate', label: 'Moderate' };
      if (val <= 7) return { cls: 'high', label: 'High' };
      return { cls: 'dangerous', label: 'Very High' };
    case 'humidity':
      if (val < 40) return { cls: 'moderate', label: 'Dry' };
      if (val <= 70) return { cls: 'good', label: 'Comfortable' };
      return { cls: 'moderate', label: 'Humid' };
    case 'windSpeed':
      if (val < 20) return { cls: 'good', label: 'Calm' };
      if (val < 40) return { cls: 'moderate', label: 'Moderate' };
      return { cls: 'high', label: 'Strong' };
    case 'rain':
      return val === 0 ? { cls: 'good', label: 'No Rain' } : { cls: 'moderate', label: 'Raining' };
    default:
      return { cls: 'good', label: 'Normal' };
  }
}

function getSparklineData(history, key) {
  if (!history) return [];
  return history.slice(-16).map(h => h[key] != null ? h[key] : 0);
}

function renderSensorGrid(data) {
  const grid = $('sensor-grid');
  if (!grid) return;

  const isInitialRender = grid.childElementCount === 0;

  grid.innerHTML = SENSORS.map((sensor, idx) => {
    const { val, display, trend } = getSensorValue(data, sensor.key);
    const status = getSensorStatus(sensor.key, val);
    const sparkData = getSparklineData(data.history, sensor.key === 'windSpeed' ? 'windSpeed' : sensor.key);
    const spark = sparkData.length > 2 ? Charts.sparkline(sparkData, { w: 80, h: 30, color: sensor.sparkColor }) : '';

    const trendHtml = trend
      ? `<div class="sc-trend ${trend.dir}">${trend.label}</div>`
      : '';

    const animClass = isInitialRender ? `anim-fade-up anim-delay-${Math.min(idx + 1, 6)}` : '';

    return `
      <div class="sensor-card ${animClass}"
           role="listitem"
           tabindex="0"
           data-sensor="${sensor.key}"
           aria-label="${sensor.label}: ${display}"
           title="Click for details">
        <div class="sc-top">
          <div class="sc-icon" style="background:${sensor.color}18" aria-hidden="true">${sensor.icon}</div>
          <span class="sc-status ${status.cls}" aria-label="Status: ${status.label}">${status.label}</span>
        </div>
        <div class="sc-label">${sensor.label}</div>
        <div class="sc-value" aria-live="polite">
          ${display === 'N/A' || display === '—' || display.includes('°') || display.includes('%') || display.includes('km') || display.includes('hPa') || display.includes('Rain')
        ? display
        : `${display}<span class="sc-unit">${sensor.unit}</span>`}
        </div>
        ${trendHtml}
        <div class="sc-sparkline" aria-hidden="true">${spark}</div>
      </div>`;
  }).join('');

  grid.querySelectorAll('.sensor-card').forEach(card => {
    card.addEventListener('click', () => openSensorModal(card.dataset.sensor));
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openSensorModal(card.dataset.sensor); });
  });
}

// ── Hourly forecast ────────────────────────────────────────
function renderHourlyForecast(data) {
  const container = $('hourly-scroll');
  if (!container) return;

  container.innerHTML = data.hourly.slice(0, 12).map(h => `
    <div class="hourly-item ${h.isNow ? 'current-hour' : ''}" role="listitem"
         aria-label="${h.time}: ${getWeatherLabel(h.condition)}, ${h.temperature}°C">
      <div class="hourly-time">${h.isNow ? 'Now' : h.time}</div>
      <div class="hourly-icon" aria-hidden="true">${getWeatherIcon(h.condition)}</div>
      <div class="hourly-temp">${h.temperature}°C</div>
      <div class="hourly-rain" aria-label="${h.rainProbability}% rain chance">
        <i data-lucide="droplets" style="width:10px;height:10px"></i>
        ${h.rainProbability}%
      </div>
    </div>
  `).join('');

  refreshIcons();
}

// ── 7-Day forecast ─────────────────────────────────────────
function renderSevenDayForecast(data) {
  const list = $('seven-day-list');
  if (!list) return;

  list.innerHTML = data.daily.map((d, i) => `
    <div class="forecast-row ${i === 0 ? 'today' : ''}" role="listitem"
         aria-label="${d.day}: ${getWeatherLabel(d.condition)}, high ${d.high}°C low ${d.low}°C">
      <span class="fr-day">${d.day}</span>
      <span class="fr-icon" aria-hidden="true">${getWeatherIcon(d.condition)}</span>
      <span class="fr-desc">${getWeatherLabel(d.condition)}</span>
      <span class="fr-rain" aria-label="${d.rainProbability}% rain chance">
        <i data-lucide="droplets"></i>${d.rainProbability}%
      </span>
      <span class="fr-temps">
        ${d.high}° <span class="fr-low">/ ${d.low}°</span>
      </span>
    </div>
  `).join('');

  refreshIcons();
}

// ── Recommendations ────────────────────────────────────────
function renderRecommendations(iotData) {
  const list = $('reco-list');
  const doDontWrap = $('do-dont-wrap');
  if (!list) return;

  const recs = iotData.recommendations || [];
  const doDont = iotData.doDont || { dos: [], donts: [] };

  list.innerHTML = recs.slice(0, 4).map(r => `
    <div class="reco-item type-${r.type}" role="listitem">
      <span class="reco-icon" aria-hidden="true">${renderMeasureIcon(r.title, r.icon, 'sm')}</span>
      <div>
        <div class="reco-title">${r.title}</div>
        <div class="reco-message">${r.message}</div>
      </div>
    </div>
  `).join('') || '<div class="reco-item type-info"><span class="reco-icon">✅</span><div><div class="reco-title">All Good</div><div class="reco-message">Current conditions are comfortable.</div></div></div>';

  if (doDontWrap) {
    doDontWrap.innerHTML = `
      <div class="do-col">
        <h4>✓ DO</h4>
        <ul class="do-list">
          ${doDont.dos.slice(0, 4).map(d => `<li>${d}</li>`).join('')}
        </ul>
      </div>
      <div class="dont-col">
        <h4>✕ DON'T</h4>
        <ul class="dont-list">
          ${doDont.donts.slice(0, 4).map(d => `<li>${d}</li>`).join('')}
        </ul>
      </div>`;
  }
}

// ── Safety alerts ──────────────────────────────────────────
function renderSafetyAlerts(iotData) {
  const container = $('safety-alerts');
  if (!container) return;

  const alerts = iotData.safetyAlerts || [];
  if (alerts.length === 0) {
    container.innerHTML = `
      <div class="safety-ok" role="status">
        <span class="ok-icon">✅</span>
        <span>No active weather warnings. Conditions are safe.</span>
      </div>`;
    return;
  }

  container.innerHTML = alerts.map(a => `
    <div class="safety-alert level-${a.level}" role="alert">
      <div class="alert-icon" aria-hidden="true">${renderMeasureIcon(a.title, a.icon, 'md')}</div>
      <div class="alert-body">
        <div class="alert-title">${a.title}</div>
        <div class="alert-desc">${a.description}</div>
        <div class="alert-actions">
          ${a.actions.map(ac => `<div class="alert-action">${ac}</div>`).join('')}
        </div>
      </div>
    </div>
  `).join('');
}

// ── Sensor detail modal (enhanced) ────────────────────────
function openSensorModal(sensorKey) {
  const sensor = SENSORS.find(s => s.key === sensorKey);
  if (!sensor || !state.iotData) return;

  const data = state.iotData;
  const { val, display } = getSensorValue(data, sensorKey);
  const history = data.history;
  const c = data.current;

  const histVals = getSparklineData(history, sensorKey).filter(v => v != null);
  const allHist = history.map(h => h[sensorKey]).filter(v => v != null);
  const minVal = allHist.length ? Math.min(...allHist).toFixed(1) : '—';
  const maxVal = allHist.length ? Math.max(...allHist).toFixed(1) : '—';
  const avgVal = allHist.length ? (allHist.reduce((a, b) => a + b, 0) / allHist.length).toFixed(1) : '—';
  const lastUpdate = data.lastUpdate ? timeAgo(data.lastUpdate) : '—';

  const histLabels = history.slice(-16).map(h => formatTime(h.timestamp));

  const chart = histVals.length > 2
    ? Charts.areaChart(histVals, histLabels, { color: sensor.sparkColor, fillFrom: sensor.sparkColor, unit: ` ${sensor.unit}`, w: 480, h: 140 })
    : '<p class="chart-empty" style="color:var(--text-3);padding:16px;text-align:center">Not enough data for chart</p>';

  let extraHtml = '';
  if (sensorKey === 'pressure') {
    extraHtml = `<div style="display:flex;justify-content:center;margin-top:8px">
      ${Charts.pressureGauge(val, { w: 140, h: 80 })}</div>`;
  }
  if (sensorKey === 'uvIndex') {
    extraHtml = `<div style="display:flex;justify-content:center;align-items:center;gap:10px;margin-top:8px">
      ${Charts.uvArc(val, { w: 100, h: 56 })}
      <span style="font-size:0.8125rem;color:var(--text-2)">${uvCategory(val).label}</span></div>`;
  }
  if (sensorKey === 'windSpeed') {
    extraHtml = `<div style="display:flex;justify-content:center;gap:16px;align-items:center;margin-top:8px">
      ${Charts.windCompass(c.windDirectionDeg || 45, { size: 60 })}
      <div style="font-size:0.8125rem;color:var(--text-2)">Direction: <strong>${c.windDirection || 'NE'}</strong></div>
    </div>`;
  }
  if (sensorKey === 'aqi') {
    const aqiInfo = aqiCategory(val);
    extraHtml = `<div style="padding:8px 12px;background:${aqiInfo.color}15;border-radius:var(--radius-sm);margin-top:8px;font-size:0.875rem">
      <strong style="color:${aqiInfo.color}">${aqiInfo.label}</strong> — AQI ${val}</div>`;
  }

  // Check for anomaly
  const anomaly = state.anomalies?.find(a => a.type === sensorKey);
  const anomalyHtml = anomaly ? `
    <div style="margin-top:12px;padding:10px 14px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:var(--radius-sm);font-size:0.8125rem">
      ⚠️ <strong>${anomaly.title}</strong> — ${anomaly.possibleCause}
    </div>` : '';

  $('modal-header').innerHTML = `
    <div class="modal-header-icon" style="background:${sensor.color}18" aria-hidden="true">${sensor.icon}</div>
    <div>
      <div class="modal-title">${sensor.label}</div>
      <div class="modal-subtitle">Live IoT · Updated ${lastUpdate}</div>
    </div>`;

  $('modal-body').innerHTML = `
    <div class="modal-stat-grid-4">
      <div class="modal-stat">
        <div class="ms-label">Current</div>
        <div class="ms-value" style="color:${sensor.color}">${display}</div>
      </div>
      <div class="modal-stat">
        <div class="ms-label">24h Min</div>
        <div class="ms-value">${minVal} ${sensor.unit}</div>
      </div>
      <div class="modal-stat">
        <div class="ms-label">24h Max</div>
        <div class="ms-value">${maxVal} ${sensor.unit}</div>
      </div>
      <div class="modal-stat">
        <div class="ms-label">24h Avg</div>
        <div class="ms-value">${avgVal} ${sensor.unit}</div>
      </div>
    </div>
    ${anomalyHtml}
    ${extraHtml}
    <div class="modal-chart-wrap">
      <div class="modal-chart-label">24-Hour Trend</div>
      ${chart}
    </div>`;

  $('modal-overlay').classList.add('open');
  document.body.style.overflow = 'hidden';
  refreshIcons();
}

function closeModal() {
  $('modal-overlay').classList.remove('open');
  document.body.style.overflow = '';
}

// ── Sensors page ───────────────────────────────────────────
async function renderSensorsPage() {
  const grid = $('sensor-grid-detailed');
  if (!grid || !state.iotData) {
    if (grid) grid.innerHTML = renderLoadingGrid(8);
    return;
  }

  const data = state.iotData;

  // Device Health
  await renderDeviceHealth(data);

  // Anomaly Detection
  await renderAnomalyDetection(data);

  // Detailed sensor grid
  const isInitialRender = grid.querySelectorAll('.sensor-card').length === 0;

  grid.innerHTML = SENSORS.map((sensor, idx) => {
    const { val, display, trend } = getSensorValue(data, sensor.key);
    const status = getSensorStatus(sensor.key, val);
    const sparkData = getSparklineData(data.history, sensor.key);
    const spark = sparkData.length > 2 ? Charts.sparkline(sparkData, { w: 120, h: 36, color: sensor.sparkColor }) : '';
    const trendHtml = trend ? `<div class="sc-trend ${trend.dir}">${trend.label}</div>` : '';
    const animClass = isInitialRender ? `anim-fade-up anim-delay-${Math.min(idx + 1, 6)}` : '';

    return `
      <div class="sensor-card detailed ${animClass}"
           role="listitem" tabindex="0" data-sensor="${sensor.key}"
           aria-label="${sensor.label}: ${display}">
        <div class="sc-top">
          <div class="sc-icon" style="background:${sensor.color}18">${sensor.icon}</div>
          <span class="sc-status ${status.cls}">${status.label}</span>
        </div>
        <div class="sc-label">${sensor.label}</div>
        <div class="sc-value">${display}</div>
        ${trendHtml}
        <div class="sc-sparkline" aria-hidden="true">${spark}</div>
        <button class="btn-add-location" style="margin-top:8px;font-size:0.75rem" onclick="openSensorModal('${sensor.key}')">
          View Details
        </button>
      </div>`;
  }).join('');

  grid.querySelectorAll('.sensor-card').forEach(card => {
    card.addEventListener('click', () => openSensorModal(card.dataset.sensor));
  });
  refreshIcons();
}

// ── IoT Device Health ──────────────────────────────────────
async function renderDeviceHealth(iotData) {
  const content = $('device-health-content');
  const badge = $('device-status-badge');
  if (!content) return;

  try {
    const health = await API.getDeviceHealth(iotData?.status);
    state.deviceHealth = health;
    const device = health.device;
    const online = device.online;

    if (badge) {
      badge.className = `model-status-badge ${online ? 'healthy' : 'warning'}`;
      badge.textContent = online ? '● Healthy' : '⚠ Offline';
    }

    content.innerHTML = `
      <div class="device-hero">
        <div class="device-status-icon ${online ? 'online' : 'offline'}">
          ${online ? '📡' : '📵'}
        </div>
        <div class="device-info-header">
          <h3>${device.name}</h3>
          <p>${device.id} · Firmware ${device.firmware}</p>
          <div class="device-meta-row">
            <div class="device-meta-badge ${online ? 'online' : 'offline'}">
              ${online ? '● Online' : '● Offline'}
            </div>
            <div class="device-meta-badge">🔋 ${device.battery}%</div>
            <div class="device-meta-badge">📶 ${device.wifiQuality}</div>
            <div class="device-meta-badge">⏱ Uptime: ${device.uptime}h</div>
            <div class="device-meta-badge">📊 ${health.totalReadingsToday} readings today</div>
            <div class="device-meta-badge">📍 ${device.location.city}</div>
          </div>
        </div>
      </div>
      <div class="sensor-health-grid">
        ${health.sensors.map(s => {
      const minsSince = Math.round((Date.now() - new Date(s.lastSeen).getTime()) / 60000);
      const statusCls = !s.online ? 'offline' : minsSince > 5 ? 'stale' : 'online';
      const statusLabel = !s.online ? 'Offline' : minsSince > 5 ? 'Stale' : 'Live';
      return `
          <div class="sensor-health-item">
            <div class="shi-icon">${renderMeasureIcon(s.id || s.name, s.icon, 'sm')}</div>
            <div class="shi-info">
              <div class="shi-name">${s.name}</div>
              <div class="shi-val">${s.value} · ${statusLabel} · ${minsSince < 1 ? 'now' : minsSince + 'm ago'}</div>
            </div>
            <div class="shi-dot ${statusCls}"></div>
          </div>`;
    }).join('')}
      </div>`;
  } catch {
    content.innerHTML = '<p style="color:var(--text-3);padding:16px">Device health data unavailable.</p>';
  }
}

// ── Anomaly Detection ──────────────────────────────────────
async function renderAnomalyDetection(iotData) {
  const content = $('anomaly-content');
  if (!content || !iotData) return;

  try {
    const anomalies = await API.getAnomalies(iotData.history, iotData.current);
    state.anomalies = anomalies;

    if (anomalies.length === 0) {
      content.innerHTML = `
        <div class="anomaly-ok">
          <span style="font-size:1.5rem">✅</span>
          <div>
            <strong>All readings are within normal ranges.</strong><br>
            <span style="font-size:0.8125rem;color:var(--text-3)">Continuous statistical monitoring is active. Z-score and IQR checks passed.</span>
          </div>
        </div>`;
      return;
    }

    content.innerHTML = `
      <div class="anomaly-list">
        ${anomalies.map(a => `
          <div class="anomaly-card severity-${a.severity}">
            <div class="anomaly-icon">${renderMeasureIcon(a.type || a.title, a.icon, 'md')}</div>
            <div class="anomaly-body">
              <div class="anomaly-title">${a.title}</div>
              <div class="anomaly-detail">
                Current: <strong>${a.current}</strong> — Expected range: ${a.expected}
              </div>
              <div class="anomaly-detail" style="margin-top:4px;font-style:italic">
                Possible cause: ${a.possibleCause}
              </div>
              <div class="anomaly-meta">
                <span class="anomaly-badge">Z-score: ${a.zScore}</span>
                <span class="anomaly-badge">${a.severity.toUpperCase()}</span>
                <span class="anomaly-badge" style="background:rgba(0,0,0,0.05);color:var(--text-3)">
                  ${formatTime(a.detected)}
                </span>
              </div>
            </div>
          </div>`).join('')}
      </div>`;
  } catch {
    content.innerHTML = '<p style="color:var(--text-3);padding:16px">Anomaly detection unavailable.</p>';
  }
}

// ── Unified AI Prediction + 7-Day Forecast page ──────────
function renderAIPage() {
  renderForecastPage();
}

// ── Local vs External comparison (Search page) ─────────────
function renderLocalVsExternal() {
  const searchResult = $('local-vs-ext-search');
  const iotData = state.iotData;
  const extData = state.externalWeather;
  if (!searchResult || !extData) return;

  const iotLabel = iotData?.location?.city || state.deviceHealth?.device?.location?.city || 'Local Station';
  const result = API.getLocalVsExternal(iotData?.current, extData?.current, iotLabel);
  if (!result.available) {
    hide(searchResult);
    return;
  }

  const fmtVal = (v, unit) => v != null ? `${v}${unit ? ' ' + unit : ''}` : 'N/A';
  const fmtDiff = (d, unit) => d != null ? `${d > 0 ? '+' : ''}${d}${unit ? ' ' + unit : ''}` : 'N/A';

  const rowsHtml = result.compared.map(row => `
    <tr>
      <td>${row.label}</td>
      <td class="iot-val">${fmtVal(row.iotVal, row.unit)}</td>
      <td class="ext-val">${fmtVal(row.extVal, row.unit)}</td>
      <td class="${row.significance === 'significant' ? 'diff-sig' : 'diff-norm'}">${fmtDiff(row.diff, row.unit)}</td>
    </tr>`).join('');

  show(searchResult);
  searchResult.style.display = '';
  searchResult.innerHTML = `
    <div class="card">
      <div class="section-header" style="margin-bottom:12px">
        <h3>📍 Local vs External Comparison</h3>
      </div>
      <table class="lve-table">
        <thead>
          <tr>
            <th>Parameter</th>
            <th>🏠 ${result.iotLocation}</th>
            <th>🌐 ${result.externalLocation}</th>
            <th>Difference</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="lve-insight">💡 ${result.insight}</div>
    </div>`;
}

// ── Unified AI Prediction & 7-Day Forecast page ────────────
function renderForecastPage() {
  const container = $('forecast-full-content');
  if (!container || !state.aiPrediction) {
    if (container) container.innerHTML = renderSkeletonState('Loading AI prediction & forecast…');
    return;
  }

  const data = state.aiPrediction;
  const daily = data.daily || [];
  const hourly = data.hourly || [];
  const histTemps = hourly.map(h => h.temperature);
  const histLabels = hourly.slice(0, 16).map(h => h.time);
  const chart = histTemps.length >= 2
    ? Charts.areaChart(histTemps.slice(0, 16), histLabels, {
        color: '#8B5CF6', fillFrom: '#8B5CF6', unit: '°C', w: 680, h: 160
      })
    : '<p style="color:var(--text-3);padding:16px;text-align:center">Chart unavailable</p>';

  container.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div class="section-header">
        <div>
          <h3>AI Temperature Forecast — Next 24 Hours</h3>
          <p style="margin-top:4px;font-size:0.8125rem;color:var(--text-3)">Model: ${data.modelVersion} · ${data.dataPoints?.toLocaleString() || '—'} forecast days · ${data.confidence}% confidence</p>
        </div>
        <span class="badge badge-ai">⬡ AI PREDICTED</span>
      </div>
      <div style="margin-top:8px;overflow:hidden;border-radius:var(--radius-md);background:var(--surface-2);padding:12px">
        ${chart}
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="section-header"><h3>7-Day Forecast Overview</h3></div>
      <div class="seven-day-list">
        ${daily.map((d, i) => `
          <div class="forecast-row ${i === 0 ? 'today' : ''}" style="border-bottom:1px solid var(--border);padding:14px 12px">
            <span class="fr-day" style="width:100px">${d.day}<br><span style="font-size:0.75rem;color:var(--text-3)">${d.date}</span></span>
            <span class="fr-icon">${getWeatherIcon(d.condition)}</span>
            <span class="fr-desc" style="display:block">${getWeatherLabel(d.condition)}</span>
            <div style="flex:1;margin-left:8px">
              <div style="display:flex;align-items:center;gap:6px;font-size:0.8125rem;color:var(--text-3)">
                <i data-lucide="droplets" style="width:12px;height:12px"></i> ${d.rainProbability}% rain
                &nbsp;·&nbsp;
                <i data-lucide="wind" style="width:12px;height:12px"></i> ${d.wind} km/h
                &nbsp;·&nbsp;
                ${renderMeasureIcon('humidity', '', 'xs')} ${d.humidity}% humid
              </div>
            </div>
            <span class="fr-temps">${d.high}° <span class="fr-low">/ ${d.low}°</span></span>
          </div>`).join('')}
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="section-header"><h3>Hourly Detail</h3></div>
      <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:0.875rem">
          <thead>
            <tr style="color:var(--text-3);font-size:0.75rem;font-weight:600;border-bottom:1px solid var(--border)">
              <th style="padding:8px 12px;text-align:left">Time</th>
              <th style="padding:8px 12px;text-align:left">Condition</th>
              <th style="padding:8px 12px;text-align:right">Temp</th>
              <th style="padding:8px 12px;text-align:right">Humidity</th>
              <th style="padding:8px 12px;text-align:right">Rain %</th>
              <th style="padding:8px 12px;text-align:right">Wind</th>
              <th style="padding:8px 12px;text-align:right">Confidence</th>
            </tr>
          </thead>
          <tbody>
            ${hourly.slice(0, 24).map(h => `
              <tr style="${h.isNow ? 'background:var(--ai-bg);font-weight:600' : ''};border-bottom:1px solid var(--border)">
                <td style="padding:8px 12px">${h.isNow ? '<strong>Now</strong>' : h.time}</td>
                <td style="padding:8px 12px">${getWeatherIcon(h.condition)} ${getWeatherLabel(h.condition)}</td>
                <td style="padding:8px 12px;text-align:right;font-weight:600">${h.temperature}°C</td>
                <td style="padding:8px 12px;text-align:right">${h.humidity}%</td>
                <td style="padding:8px 12px;text-align:right;color:#60A5FA">${h.rainProbability}%</td>
                <td style="padding:8px 12px;text-align:right">${h.windSpeed} km/h</td>
                <td style="padding:8px 12px;text-align:right;color:var(--text-3)">${h.confidence}%</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card" style="padding:14px 16px;background:var(--ai-bg);border:1px solid var(--ai-border)">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <span style="font-size:1.2rem">🤖</span>
        <strong style="color:var(--ai-color)">AI Summary</strong>
        <span class="badge badge-ai" style="margin-left:auto">Generated by Local AI Model</span>
      </div>
      <p style="color:var(--text-2);line-height:1.6">${data.summary}</p>
      <p style="font-size:0.75rem;color:var(--text-3);margin-top:8px">
        Generated: ${formatTime(data.generated)} · Confidence: ${data.confidence}% · Model: ${data.modelVersion}
      </p>
    </div>`;

  refreshIcons();
}

// ── Intelligence page ──────────────────────────────────────
function renderIntelligencePage() {
  const container = $('intelligence-full-content');
  if (!container || !state.iotData) {
    if (container) container.innerHTML = renderSkeletonState('Loading…');
    return;
  }

  const iotData = state.iotData;
  const recs = iotData.recommendations || [];
  const doDont = iotData.doDont || { dos: [], donts: [] };
  const alerts = iotData.safetyAlerts || [];

  container.innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
      <div class="card">
        <div class="section-header"><h3>Recommendations</h3></div>
        <div class="reco-list">
          ${recs.map(r => `
            <div class="reco-item type-${r.type}">
              <span class="reco-icon">${renderMeasureIcon(r.title, r.icon, 'sm')}</span>
              <div>
                <div class="reco-title">${r.title}</div>
                <div class="reco-message">${r.message}</div>
              </div>
            </div>`).join('')}
        </div>
      </div>
      <div class="card">
        <div class="section-header"><h3>Do's &amp; Don'ts</h3></div>
        <div class="do-dont">
          <div class="do-col">
            <h4>✓ DO</h4>
            <ul class="do-list">${doDont.dos.map(d => `<li>${d}</li>`).join('')}</ul>
          </div>
          <div class="dont-col">
            <h4>✕ DON'T</h4>
            <ul class="dont-list">${doDont.donts.map(d => `<li>${d}</li>`).join('')}</ul>
          </div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="section-header"><h3>Safety Status</h3></div>
      <div class="safety-alerts">
        ${alerts.length === 0
      ? `<div class="safety-ok"><span class="ok-icon">✅</span><span>No active warnings. All conditions are within safe ranges.</span></div>`
      : alerts.map(a => `
            <div class="safety-alert level-${a.level}">
              <div class="alert-icon">${renderMeasureIcon(a.title, a.icon, 'md')}</div>
              <div class="alert-body">
                <div class="alert-title">${a.title}</div>
                <div class="alert-desc">${a.description}</div>
                <div class="alert-actions">${a.actions.map(ac => `<div class="alert-action">${ac}</div>`).join('')}</div>
              </div>
            </div>`).join('')}
      </div>
    </div>`;
}

// ── Analytics page ─────────────────────────────────────────
async function renderAnalyticsPage() {
  await loadHistoricalData(state.analyticsRange);
  renderSystemAnalytics();
}

async function loadHistoricalData(range) {
  const chartWrap = $('analytics-chart-wrap');
  const statsRow = $('analytics-stats-row');
  const title = $('analytics-chart-title');
  const sensor = state.analyticsSensor;

  if (chartWrap) chartWrap.innerHTML = '<div class="skeleton skel-block" style="height:160px"></div>';

  try {
    const history = await API.getHistoricalData(range);
    state.historicalData = history;

    const validRows = history.filter(h => h[sensor] != null);
    const values = validRows.map(h => h[sensor]);
    const labels = validRows.map(h => {
      if (range === '7d' || range === '30d') {
        return new Date(h.timestamp).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      }
      return formatTime(h.timestamp);
    });

    const sensorDef = SENSORS.find(s => s.key === sensor) || SENSORS[0];

    if (title) {
      const sensorName = sensorDef.label;
      const rangeLabel = { '1h': 'Last 1h', '6h': 'Last 6h', '12h': 'Last 12h', '24h': 'Last 24h', '7d': 'Last 7 days', '30d': 'Last 30 days' }[range] || range;
      title.textContent = `${sensorName} — ${rangeLabel}`;
    }

    if (chartWrap && values.length >= 2) {
      chartWrap.innerHTML = `
        <div style="padding:12px;background:var(--surface-2);border-radius:var(--radius-md);overflow:hidden">
          ${Charts.areaChart(values, labels, {
        color: sensorDef.sparkColor,
        fillFrom: sensorDef.sparkColor,
        unit: ` ${sensorDef.unit}`,
        w: 720, h: 160
      })}
        </div>`;
    } else if (chartWrap) {
      chartWrap.innerHTML = '<p style="color:var(--text-3);padding:24px;text-align:center">Not enough data points for this range.</p>';
    }

    // Stats
    if (statsRow) {
      if (values.length) {
        const min = Math.min(...values).toFixed(1);
        const max = Math.max(...values).toFixed(1);
        const avg = (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1);
        statsRow.innerHTML = `
          <div class="astat"><div class="astat-label">Min</div><div class="astat-value">${min}<span class="astat-unit">${sensorDef.unit}</span></div></div>
          <div class="astat"><div class="astat-label">Max</div><div class="astat-value">${max}<span class="astat-unit">${sensorDef.unit}</span></div></div>
          <div class="astat"><div class="astat-label">Average</div><div class="astat-value">${avg}<span class="astat-unit">${sensorDef.unit}</span></div></div>
          <div class="astat"><div class="astat-label">Readings</div><div class="astat-value">${values.length}</div></div>`;
      } else {
        statsRow.innerHTML = `
          <div class="astat"><div class="astat-label">Min</div><div class="astat-value">—</div></div>
          <div class="astat"><div class="astat-label">Max</div><div class="astat-value">—</div></div>
          <div class="astat"><div class="astat-label">Average</div><div class="astat-value">—</div></div>
          <div class="astat"><div class="astat-label">Readings</div><div class="astat-value">0</div></div>`;
      }
    }
  } catch {
    if (chartWrap) chartWrap.innerHTML = '<p style="color:var(--text-3);padding:24px;text-align:center">Failed to load historical data.</p>';
  }
}

async function renderSystemAnalytics() {
  const grid = $('system-analytics-grid');
  if (!grid) return;

  try {
    const analytics = await API.getSystemAnalytics();
    state.systemAnalytics = analytics;

    const items = [
      { icon: '📡', value: analytics.totalReadings.toLocaleString(), label: 'Total Readings' },
      { icon: '🤖', value: analytics.totalPredictions.toLocaleString(), label: 'Total Predictions' },
      { icon: '🎯', value: analytics.averageAccuracy + '%', label: 'Avg Accuracy' },
      { icon: '⚡', value: analytics.totalAnomalies, label: 'Anomalies Detected' },
      { icon: '🔔', value: analytics.totalAlerts, label: 'Alerts Generated' },
      { icon: '📶', value: analytics.iotUptime + '%', label: 'IoT Uptime' },
      { icon: '🗃️', value: analytics.dataAvailability + '%', label: 'Data Availability' },
      { icon: '⏱', value: analytics.avgResponseTime, label: 'Avg Response Time' },
    ];

    grid.innerHTML = items.map(it => `
      <div class="sag-card">
        <div class="sag-icon">${it.icon}</div>
        <div class="sag-value">${it.value}</div>
        <div class="sag-label">${it.label}</div>
      </div>`).join('');
  } catch {
    grid.innerHTML = '<p style="color:var(--text-3)">Analytics unavailable.</p>';
  }
}

// ── Map page ───────────────────────────────────────────────
function renderMapPage() {
  const stationReadings = $('map-station-readings');
  if (!stationReadings) return;

  const loc = getActiveCoordinates();
  const c = state.iotData?.current || {};
  setText('map-station-name', state.deviceHealth?.device?.name || 'WeatherIQ Station Alpha');
  setText('map-station-loc', `${loc.city}${loc.state ? ', ' + loc.state : ''} — ${Number(loc.lat).toFixed(4)}°N ${Number(loc.lng).toFixed(4)}°E`);

  stationReadings.innerHTML = [
    { label: 'Temperature', value: c.temperature != null ? `${c.temperature}°C` : 'N/A' },
    { label: 'Humidity', value: c.humidity != null ? `${c.humidity}%` : 'N/A' },
    { label: 'AQI', value: c.aqi != null ? `${c.aqi}` : 'N/A' },
    { label: 'Pressure', value: c.pressure != null ? `${c.pressure} hPa` : 'N/A' },
    { label: 'Wind', value: c.windSpeed != null ? `${c.windSpeed} km/h` : 'N/A' },
  ].map(r => `
    <div class="sic-reading">
      <div class="sic-reading-label">${r.label}</div>
      <div class="sic-reading-value">${r.value}</div>
    </div>`).join('');
}

// ── Search page ────────────────────────────────────────────
function renderSearchResults(results, containerId) {
  const container = $(containerId);
  if (!container) return;

  if (!results || results.length === 0) {
    container.innerHTML = `
      <div class="state-card">
        <div class="state-icon">🔍</div>
        <div class="state-title">No results found</div>
        <div class="state-msg">Try a different city name</div>
      </div>`;
    return;
  }

  container.innerHTML = results.map(loc => `
    <div class="search-result-card" role="option" data-loc='${JSON.stringify(loc)}' tabindex="0">
      <div class="src-location">
        <i data-lucide="map-pin"></i>
        <div>
          <div class="src-city">${loc.city}</div>
          <div class="src-state">${loc.state}, ${loc.country}</div>
        </div>
      </div>
      <div class="src-arrow"><i data-lucide="chevron-right"></i></div>
    </div>`).join('');

  container.querySelectorAll('.search-result-card').forEach(card => {
    const loc = JSON.parse(card.dataset.loc);
    card.addEventListener('click', () => loadExternalWeather(loc));
    card.addEventListener('keydown', e => { if (e.key === 'Enter') loadExternalWeather(loc); });
  });

  refreshIcons();
}

async function loadExternalWeather(loc) {
  const resultDiv = $('ext-weather-result');
  if (!resultDiv) return;

  show(resultDiv);
  resultDiv.innerHTML = `<div class="card" style="text-align:center;padding:32px">
    <div class="spinner" style="margin:0 auto"></div>
    <p style="margin-top:10px;color:var(--text-3)">Loading weather for ${loc.city}…</p>
  </div>`;

  try {
    const data = await API.getExternalWeather(loc);
    state.externalWeather = data;
    recordRecentSearch(loc, data);
    renderExternalWeatherCard(data, resultDiv);

    // Show comparison after external weather loads
    renderLocalVsExternal();

    const lveSearch = $('local-vs-ext-search');
    if (lveSearch) lveSearch.style.display = '';
  } catch {
    resultDiv.innerHTML = `<div class="state-card card">
      <div class="state-icon">⚠️</div>
      <div class="state-title">Weather Unavailable</div>
      <div class="state-msg">Could not load weather for ${loc.city}. Try again.</div>
    </div>`;
  }
}

function renderExternalWeatherCard(data, container) {
  const c = data.current;
  const loc = data.location;
  const isSaved = state.savedLocations.some(s => s.city === loc.city);

  container.innerHTML = `
    <div class="card ext-weather-card">
      <div class="ext-header">
        <div>
          <span class="badge badge-ext">↗ EXTERNAL WEATHER</span>
          <div style="margin-top:8px">
            <div style="font-size:1rem;font-weight:700">${loc.city}</div>
            <div style="font-size:0.8125rem;color:var(--text-3)">${loc.state}, ${loc.country}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${!isSaved
      ? `<button class="btn-add-location" id="save-ext-loc" data-loc='${JSON.stringify(loc)}'>
                <i data-lucide="bookmark-plus"></i> Save Location
               </button>`
      : `<span class="badge badge-success">✓ Saved</span>`}
        </div>
      </div>
      <div class="ext-temp-row">
        <div class="ext-icon" aria-hidden="true">${getWeatherIcon(c.condition)}</div>
        <div class="ext-temp">${Math.round(c.temperature)}</div>
        <div class="ext-unit">°C</div>
        <div style="margin-left:12px">
          <div style="font-size:1.1rem;font-weight:600;color:var(--text-1)">${getWeatherLabel(c.condition)}</div>
          <div style="font-size:0.875rem;color:var(--text-3)">Feels like ${Math.round(c.feelsLike)}°C</div>
        </div>
      </div>
      <div class="ext-details">
        <div class="ext-detail-item"><div class="label">Humidity</div><div class="value">${c.humidity}%</div></div>
        <div class="ext-detail-item"><div class="label">Wind</div><div class="value">${c.windSpeed} km/h</div></div>
        <div class="ext-detail-item"><div class="label">Pressure</div><div class="value">${c.pressure} hPa</div></div>
        <div class="ext-detail-item"><div class="label">Visibility</div><div class="value">${c.visibility} km</div></div>
        <div class="ext-detail-item"><div class="label">AQI</div><div class="value" style="color:${c.aqiInfo?.color}">${c.aqi}</div></div>
        <div class="ext-detail-item"><div class="label">UV Index</div><div class="value" style="color:${c.uvInfo?.color}">${c.uvIndex}</div></div>
      </div>
      <p style="font-size:0.75rem;color:var(--text-3);margin-top:12px;text-align:right">
        Fetched at ${formatTime(data.fetchedAt)}
      </p>
    </div>`;

  const saveBtn = $('save-ext-loc');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => saveLocation(JSON.parse(saveBtn.dataset.loc), c.temperature, c.condition));
  }

  refreshIcons();
}

// ── Topbar search dropdown ─────────────────────────────────
function renderTopbarSearchDropdown(results) {
  const dd = $('topbar-search-dropdown');
  if (!dd) return;

  if (!results || results.length === 0) {
    dd.classList.remove('visible');
    return;
  }

  dd.innerHTML = results.map(loc => `
    <div class="search-result-item" role="option" data-loc='${JSON.stringify(loc)}' tabindex="0">
      <i data-lucide="map-pin" aria-hidden="true"></i>
      <div>
        <div class="sri-city">${loc.city}</div>
        <div class="sri-state">${loc.state}, ${loc.country}</div>
      </div>
    </div>`).join('');

  dd.querySelectorAll('.search-result-item').forEach(item => {
    const loc = JSON.parse(item.dataset.loc);
    item.addEventListener('click', () => {
      dd.classList.remove('visible');
      $('topbar-search-input').value = '';
      navigateTo('search');
      setTimeout(() => loadExternalWeather(loc), 100);
    });
  });

  dd.classList.add('visible');
  refreshIcons();
}

// ── Saved & Recently Searched locations ──────────────────
function loadRecentSearches() {
  try {
    const raw = localStorage.getItem('wiq-recent-searches');
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length > 0) {
      state.recentSearches = parsed.slice(0, 4);
      return;
    }
  } catch {}
  state.recentSearches = (state.savedLocations && state.savedLocations.length > 0)
    ? state.savedLocations.slice(0, 2).map(s => ({ ...s }))
    : [
        { city: 'Kolkata', state: 'West Bengal', country: 'India', lat: 22.5726, lng: 88.3639, temp: 29, condition: 'partly_cloudy' },
        { city: 'Darjeeling', state: 'West Bengal', country: 'India', lat: 27.0360, lng: 88.2627, temp: 16, condition: 'cloudy' },
      ];
}

function recordRecentSearch(loc, extData) {
  if (!loc || !loc.city) return;
  const entry = {
    city: loc.city,
    state: loc.state || '',
    country: loc.country || '',
    lat: loc.lat,
    lng: loc.lng,
    temp: extData?.current?.temperature != null ? Math.round(extData.current.temperature) : null,
    condition: extData?.current?.condition || 'partly_cloudy',
  };
  state.recentSearches = [
    entry,
    ...(state.recentSearches || []).filter(item => item.city !== loc.city),
  ].slice(0, 4);
  try { localStorage.setItem('wiq-recent-searches', JSON.stringify(state.recentSearches)); } catch {}
  renderRecentSearches();
}

async function refreshRecentSearchesLive() {
  const list = (state.recentSearches || []).slice(0, 2);
  if (!list.length || typeof API?.getExternalWeather !== 'function') return;
  await Promise.allSettled(list.map(async item => {
    if (item.lat == null || item.lng == null) return;
    const ext = await API.getExternalWeather(item);
    if (ext?.current) {
      item.temp = Math.round(ext.current.temperature);
      item.condition = ext.current.condition;
    }
  }));
  try { localStorage.setItem('wiq-recent-searches', JSON.stringify(state.recentSearches)); } catch {}
  renderRecentSearches();
}

function renderRecentSearches() {
  const wrap = $('recent-search-list');
  if (!wrap) return;
  const items = (state.recentSearches && state.recentSearches.length > 0)
    ? state.recentSearches.slice(0, 2)
    : (state.savedLocations || []).slice(0, 2);

  if (!items.length) {
    wrap.innerHTML = '<div style="font-size:0.8125rem;color:var(--text-3);padding:12px 0">Search a city to track it here.</div>';
    return;
  }

  wrap.innerHTML = items.map((loc, idx) => `
    <div class="recent-city-card" data-recent-idx="${idx}" role="button" tabindex="0">
      <div class="rcc-left">
        ${getBentoWeatherSvg(loc.condition || 'partly_cloudy', false, false)}
        <div style="min-width:0">
          <div class="rcc-city">${escapeAssistantHtml(loc.city)}${loc.country ? ', ' + escapeAssistantHtml(loc.country) : ''}</div>
          <div class="rcc-cond">${getWeatherLabel(loc.condition || 'partly_cloudy')}</div>
        </div>
      </div>
      <div class="rcc-temp">${loc.temp != null ? Math.round(loc.temp) + '°' : '--°'}</div>
    </div>`).join('');

  wrap.querySelectorAll('.recent-city-card').forEach(card => {
    const loc = items[Number(card.dataset.recentIdx)];
    const openLoc = () => {
      if (!loc) return;
      navigateTo('search');
      setTimeout(() => loadExternalWeather(loc), 80);
    };
    card.addEventListener('click', openLoc);
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openLoc(); });
  });
}

// ── Saved locations ────────────────────────────────────────
function loadSavedLocations() {
  try {
    const stored = localStorage.getItem('wiq-saved');
    state.savedLocations = stored ? JSON.parse(stored) : MockData.getDefaultSavedLocations();
  } catch {
    state.savedLocations = MockData.getDefaultSavedLocations();
  }
}

function persistSavedLocations() {
  localStorage.setItem('wiq-saved', JSON.stringify(state.savedLocations));
}

function saveLocation(loc, temp, condition) {
  if (state.savedLocations.find(s => s.city === loc.city)) return;
  state.savedLocations.push({
    id: Date.now(),
    city: loc.city,
    state: loc.state,
    country: loc.country,
    lat: loc.lat,
    lng: loc.lng,
    temp: Math.round(temp),
    condition: condition,
  });
  persistSavedLocations();
  renderSavedLocations();
}

function removeLocation(id) {
  state.savedLocations = state.savedLocations.filter(s => s.id !== id);
  persistSavedLocations();
  renderSavedLocations();
}

function renderSavedLocations() {
  const list = $('saved-list');
  if (!list) return;

  if (state.savedLocations.length === 0) {
    list.innerHTML = `
      <div class="saved-empty">
        <div class="empty-icon">📍</div>
        <p>No saved locations yet.<br>Search for a city and save it here.</p>
      </div>`;
    return;
  }

  list.innerHTML = state.savedLocations.map(loc => `
    <div class="saved-card" role="listitem" data-loc='${JSON.stringify(loc)}'>
      <div class="saved-info">
        <span class="saved-icon-wrap" aria-hidden="true">📍</span>
        <div>
          <div class="saved-city">${loc.city}</div>
          <div class="saved-state">${loc.state}, ${loc.country}</div>
        </div>
      </div>
      <div class="saved-weather">
        <span class="saved-temp">${loc.temp}°C</span>
        <span aria-hidden="true">${getWeatherIcon(loc.condition)}</span>
        <button class="saved-remove" data-id="${loc.id}" aria-label="Remove ${loc.city} from saved locations">
          <i data-lucide="trash-2"></i>
        </button>
      </div>
    </div>`).join('');

  list.querySelectorAll('.saved-card').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('.saved-remove')) return;
      const loc = JSON.parse(card.dataset.loc);
      navigateTo('search');
      setTimeout(() => loadExternalWeather(loc), 100);
    });
  });

  list.querySelectorAll('.saved-remove').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      removeLocation(+btn.dataset.id);
    });
  });

  refreshIcons();
}

function renderSettingsDeviceCard(iotData, deviceHealth) {
  const dev = deviceHealth?.device || {};
  const devLoc = dev.location || iotData?.location || {};
  const statusVal = dev.status || iotData?.status || '—';
  const lastUpdate = dev.lastComm || iotData?.lastUpdate;
  const sigVal = dev.wifiQuality || (iotData?.signalStrength != null ? `${iotData.signalStrength}%` : iotData?.signal) || '—';
  const batteryVal = dev.battery != null ? `${dev.battery}%` : (iotData?.batteryLevel != null ? `${iotData.batteryLevel}%` : '—');
  const uptimeVal = dev.uptime != null ? `${dev.uptime}h` : '—';

  return `
    <div class="di-row"><span class="di-key">Device ID</span><span class="di-value">${dev.id || iotData?.deviceId || '—'}</span></div>
    <div class="di-row"><span class="di-key">Station Name</span><span class="di-value">${dev.name || 'WeatherIQ Station'}</span></div>
    <div class="di-row"><span class="di-key">Firmware</span><span class="di-value">${dev.firmware || iotData?.firmwareVersion || '—'}</span></div>
    <div class="di-row"><span class="di-key">Battery</span><span class="di-value">${batteryVal}</span></div>
    <div class="di-row"><span class="di-key">Signal Quality</span><span class="di-value">${sigVal}</span></div>
    <div class="di-row"><span class="di-key">Uptime</span><span class="di-value">${uptimeVal}</span></div>
    <div class="di-row"><span class="di-key">Status</span>
      <span class="di-value" style="color:${dev.online === false || statusVal === 'offline' ? 'var(--danger)' : 'var(--iot-color)'}">${statusVal}</span>
    </div>
    <div class="di-row"><span class="di-key">Last Update</span>
      <span class="di-value">${lastUpdate ? timeAgo(lastUpdate) : '—'}</span>
    </div>
    <div class="di-row"><span class="di-key">Location</span>
      <span class="di-value">${devLoc.city || '—'}${devLoc.state ? ', ' + devLoc.state : ''}</span>
    </div>`;
}

// ── Settings page (extended with tabs) ────────────────────
function renderSettings() {
  const container = $('settings-content');
  if (!container) return;

  const iotData = state.iotData;
  const notifSettings = window.NotificationsManager ? NotificationsManager.getSettings() : {};
  const activeTab = state.settingsTab || 'general';

  container.innerHTML = `
    <!-- Settings Tabs -->
    <div class="settings-tab-row">
      <button class="settings-tab ${activeTab === 'general' ? 'active' : ''}" data-settings-tab="general">⚙️ General</button>
      <button class="settings-tab ${activeTab === 'alerts' ? 'active' : ''}" data-settings-tab="alerts">🔔 Alerts</button>
      <button class="settings-tab ${activeTab === 'device' ? 'active' : ''}" data-settings-tab="device">📡 Device</button>
      <button class="settings-tab ${activeTab === 'demo' ? 'active' : ''}" data-settings-tab="demo">🎭 Demo</button>
      <button class="settings-tab ${activeTab === 'about' ? 'active' : ''}" data-settings-tab="about">ℹ️ About</button>
    </div>

    <!-- Tab: General -->
    <div class="settings-panel ${activeTab === 'general' ? 'active' : ''}" id="settings-panel-general">
      <div class="settings-section">
        <h3>Appearance</h3>
        <div class="settings-row">
          <div>
            <div class="sr-label">Dark Mode</div>
            <div class="sr-desc">Switch between light and dark interface</div>
          </div>
          <label class="toggle" aria-label="Toggle dark mode">
            <input type="checkbox" id="dark-toggle" ${state.theme === 'dark' ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
      </div>
      <div class="settings-section">
        <h3>Location</h3>
        <div class="settings-row">
          <div>
            <div class="sr-label">Auto-Detect Location</div>
            <div class="sr-desc" id="auto-location-desc">${state.autoLocation && state.userLocation ? `Using browser GPS (${state.userLocation.lat}°N, ${state.userLocation.lng}°E)` : 'Use browser geolocation to override station coordinates'}</div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="auto-location-toggle" ${state.autoLocation ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
      </div>
      <div class="settings-section">
        <h3>Data Refresh</h3>
        <div class="settings-row">
          <div>
            <div class="sr-label">Auto-Refresh</div>
            <div class="sr-desc">Automatically poll live IoT sensor data every 5 seconds</div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="auto-refresh-toggle" ${state.autoRefresh ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
      </div>
      <div class="settings-section">
        <h3>AI Weather Assistant</h3>
        <p style="font-size:0.8125rem;color:var(--text-3);margin-bottom:12px">
          Uses WeatherIQ's local scikit-learn NLU + ML engine by default, or connect a live LLM provider.
        </p>
        <div class="settings-row">
          <div>
            <div class="sr-label">AI Provider</div>
            <div class="sr-desc">Auto uses server env keys or local NLU + ML</div>
          </div>
          <select class="select-input" id="llm-provider">
            <option value="auto" ${!state.llmConfig?.provider || state.llmConfig?.provider === 'auto' ? 'selected' : ''}>Auto (Local NLU+ML / Env)</option>
            <option value="gemini" ${state.llmConfig?.provider === 'gemini' ? 'selected' : ''}>Google Gemini</option>
            <option value="openai" ${state.llmConfig?.provider === 'openai' ? 'selected' : ''}>OpenAI</option>
            <option value="groq" ${state.llmConfig?.provider === 'groq' ? 'selected' : ''}>Groq</option>
            <option value="ollama" ${state.llmConfig?.provider === 'ollama' ? 'selected' : ''}>Ollama (Local)</option>
          </select>
        </div>
        <div class="settings-row">
          <div>
            <div class="sr-label">Model Name</div>
            <div class="sr-desc">Optional override (e.g. gemini-2.5-flash, gpt-4o-mini)</div>
          </div>
          <input type="text" class="select-input" id="llm-model" style="width:170px" placeholder="Default" value="${state.llmConfig?.model || ''}">
        </div>
        <div class="settings-row">
          <div>
            <div class="sr-label">API Key / Ollama URL</div>
            <div class="sr-desc">Stored locally in browser (leave blank to use .env or local NLU)</div>
          </div>
          <input type="password" class="select-input" id="llm-apikey" style="width:170px" placeholder="API key or URL" value="${state.llmConfig?.apiKey || state.llmConfig?.baseUrl || ''}">
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
          <button class="btn-add-location" id="llm-save-btn">Save AI Settings</button>
        </div>
      </div>
    </div>

    <!-- Tab: Alerts -->
    <div class="settings-panel ${activeTab === 'alerts' ? 'active' : ''}" id="settings-panel-alerts">
      <div class="settings-section">
        <h3>Alert Preferences <span id="thresh-save-status" style="font-size:0.75rem;color:var(--iot-color);font-weight:600;margin-left:8px"></span></h3>
        <div class="alert-pref-item">
          <div class="apref-left">
            <div class="apref-icon">${renderMeasureIcon('rain', '', 'md')}</div>
            <div>
              <div class="apref-label">Rain Alerts</div>
              <div class="apref-desc">Threshold: <input class="threshold-input" id="thresh-rain" type="number" value="${notifSettings.thresholds?.rain || 60}" min="0" max="100">% probability</div>
            </div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="alert-rain" ${notifSettings.rain !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="alert-pref-item">
          <div class="apref-left">
            <div class="apref-icon">${renderMeasureIcon('airQuality', '', 'md')}</div>
            <div>
              <div class="apref-label">Air Quality Alerts</div>
              <div class="apref-desc">Threshold: AQI > <input class="threshold-input" id="thresh-aqi" type="number" value="${notifSettings.thresholds?.aqi || 100}" min="0" max="500"></div>
            </div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="alert-aqi" ${notifSettings.aqi !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="alert-pref-item">
          <div class="apref-left">
            <div class="apref-icon">${renderMeasureIcon('temperature', '', 'md')}</div>
            <div>
              <div class="apref-label">High Temperature Alerts</div>
              <div class="apref-desc">Alert when temperature exceeds <input class="threshold-input" id="thresh-temp" type="number" value="${notifSettings.thresholds?.temperatureHigh || 38}" min="20" max="60">°C</div>
            </div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="alert-temp" ${notifSettings.temperature !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="alert-pref-item">
          <div class="apref-left">
            <div class="apref-icon">${renderMeasureIcon('uvIndex', '', 'md')}</div>
            <div>
              <div class="apref-label">UV Index Alerts</div>
              <div class="apref-desc">Alert when UV Index exceeds <input class="threshold-input" id="thresh-uv" type="number" value="${notifSettings.thresholds?.uv || 8}" min="0" max="11"></div>
            </div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="alert-uv" ${notifSettings.uv !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="alert-pref-item">
          <div class="apref-left">
            <div class="apref-icon">📡</div>
            <div>
              <div class="apref-label">IoT Device Offline Alert</div>
              <div class="apref-desc">Alert when IoT station goes offline</div>
            </div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="alert-iot" ${notifSettings.iotOffline !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
      </div>
      <div class="settings-section">
        <h3>Browser Notifications</h3>
        <div class="settings-row">
          <div>
            <div class="sr-label">Push Notifications</div>
            <div class="sr-desc">Receive browser push notifications for weather alerts</div>
          </div>
          <button class="btn-add-location" id="request-push-btn">Enable Push</button>
        </div>
      </div>
    </div>

    <!-- Tab: Device -->
    <div class="settings-panel ${activeTab === 'device' ? 'active' : ''}" id="settings-panel-device">
      <div class="settings-section">
        <h3>IoT Station</h3>
        <div class="device-info-card" id="settings-device-info">
          ${renderSettingsDeviceCard(iotData, state.deviceHealth)}
        </div>
      </div>
    </div>

    <!-- Tab: Demo Mode -->
    <div class="settings-panel ${activeTab === 'demo' ? 'active' : ''}" id="settings-panel-demo">
      <div class="settings-section">
        <h3>🎭 Demo Mode</h3>
        <p style="font-size:0.8125rem;color:var(--text-3);margin-bottom:16px">
          Demo mode lets you simulate specific weather events to preview how WeatherIQ responds. Data will be clearly labelled as DEMO.
        </p>
        <div class="settings-row">
          <div>
            <div class="sr-label">Enable Demo Mode</div>
            <div class="sr-desc">Replace live data with simulated scenario</div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="demo-toggle" ${state.demoMode ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div style="margin-top:14px">
          <div style="font-size:0.875rem;font-weight:600;margin-bottom:8px;color:var(--text-2)">Scenario</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${[
      { key: 'rain_event', label: `${renderMeasureIcon('rain', '', 'xs')} Rain Event` },
      { key: 'aqi_spike', label: `${renderMeasureIcon('aqi', '', 'xs')} AQI Spike` },
      { key: 'temp_spike', label: `${renderMeasureIcon('temperature', '', 'xs')} Heat Wave` },
      { key: 'clear_night', label: '🌙 Clear Night' },
    ].map(s => `
              <button class="trn-btn demo-scenario-btn ${state.demoScenario === s.key ? 'active' : ''}"
                      data-scenario="${s.key}">${s.label}</button>
            `).join('')}
          </div>
        </div>
      </div>
    </div>

    <!-- Tab: About -->
    <div class="settings-panel ${activeTab === 'about' ? 'active' : ''}" id="settings-panel-about">
      <div class="settings-section">
        <h3>About WeatherIQ</h3>
        <div class="device-info-card">
          <div class="di-row"><span class="di-key">Application</span><span class="di-value">WeatherIQ</span></div>
          <div class="di-row"><span class="di-key">Version</span><span class="di-value">2.0.0</span></div>
          <div class="di-row"><span class="di-key">AI Model</span><span class="di-value">${state.aiPrediction?.modelVersion || '—'}</span></div>
          <div class="di-row"><span class="di-key">Training Data</span><span class="di-value">${state.aiPrediction?.dataPoints?.toLocaleString() || '—'} points</span></div>
          <div class="di-row"><span class="di-key">Features</span><span class="di-value">IoT Sensors, AI Prediction, Anomaly Detection, Smart Alerts, PWA</span></div>
        </div>
      </div>
    </div>`;

  // Refresh live Device Health when Settings opens or Device tab clicked
  const refreshSettingsDevice = async () => {
    const devCard = $('settings-device-info');
    if (!devCard) return;
    try {
      const health = await API.getDeviceHealth(state.iotData?.status);
      state.deviceHealth = health;
      devCard.innerHTML = renderSettingsDeviceCard(state.iotData, health);
    } catch {}
  };
  if (!state.deviceHealth || activeTab === 'device') {
    refreshSettingsDevice();
  }

  // Wire settings tabs
  container.querySelectorAll('[data-settings-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      state.settingsTab = tab.dataset.settingsTab;
      container.querySelectorAll('[data-settings-tab]').forEach(t => t.classList.remove('active'));
      container.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      const panel = $(`settings-panel-${tab.dataset.settingsTab}`);
      if (panel) panel.classList.add('active');
      if (tab.dataset.settingsTab === 'device') refreshSettingsDevice();
    });
  });

  // Dark mode toggle
  const dt = $('dark-toggle');
  if (dt) dt.addEventListener('change', () => applyTheme(dt.checked ? 'dark' : 'light'));

  // Auto-detect browser geolocation toggle
  const autoLoc = $('auto-location-toggle');
  const autoLocDesc = $('auto-location-desc');
  if (autoLoc) {
    autoLoc.addEventListener('change', async () => {
      state.autoLocation = autoLoc.checked;
      saveUIPrefs({ autoLocation: state.autoLocation });
      if (state.autoLocation) {
        if (autoLocDesc) autoLocDesc.textContent = 'Detecting browser GPS location…';
        const loc = await requestBrowserLocation();
        if (loc) {
          if (autoLocDesc) autoLocDesc.textContent = `Using browser GPS (${loc.lat}°N, ${loc.lng}°E)`;
        } else {
          state.autoLocation = false;
          autoLoc.checked = false;
          saveUIPrefs({ autoLocation: false });
          if (autoLocDesc) autoLocDesc.textContent = 'Geolocation permission denied or unavailable';
        }
      } else {
        if (autoLocDesc) autoLocDesc.textContent = 'Use browser geolocation to override station coordinates';
        if (state.iotData) {
          renderLocation(getActiveCoordinates());
          updateSunMoonWidget(state.iotData);
          if (state.currentPage === 'map') renderMapPage();
        }
      }
    });
  }

  // Auto-refresh polling toggle
  const autoRef = $('auto-refresh-toggle');
  if (autoRef) {
    autoRef.addEventListener('change', () => {
      state.autoRefresh = autoRef.checked;
      saveUIPrefs({ autoRefresh: state.autoRefresh });
      if (state.autoRefresh) startIoTPolling();
      else stopIoTPolling();
    });
  }

  // AI Assistant provider settings
  const llmSave = $('llm-save-btn');
  if (llmSave) {
    llmSave.addEventListener('click', () => {
      const provider = $('llm-provider')?.value || 'auto';
      const model = $('llm-model')?.value?.trim() || '';
      const secretOrUrl = $('llm-apikey')?.value?.trim() || '';
      const cfg = provider === 'auto'
        ? null
        : {
            provider,
            model,
            apiKey: provider === 'ollama' ? '' : secretOrUrl,
            baseUrl: provider === 'ollama' ? secretOrUrl : '',
          };
      state.llmConfig = cfg;
      if (cfg) localStorage.setItem('wiq-llm-config', JSON.stringify(cfg));
      else localStorage.removeItem('wiq-llm-config');
      updateAssistantEngineLabel();
      llmSave.textContent = '✅ Saved';
      setTimeout(() => { llmSave.textContent = 'Save AI Settings'; }, 1500);
    });
  }

  // Demo toggle
  const demoT = $('demo-toggle');
  if (demoT) demoT.addEventListener('change', () => toggleDemoMode(demoT.checked));

  // Demo scenario buttons
  container.querySelectorAll('.demo-scenario-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.demoScenario = btn.dataset.scenario;
      container.querySelectorAll('.demo-scenario-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (state.demoMode) applyDemoScenario();
    });
  });

  // Push notifications
  const pushBtn = $('request-push-btn');
  if (pushBtn && window.NotificationsManager) {
    pushBtn.addEventListener('click', async () => {
      const granted = await NotificationsManager.requestBrowserPermission();
      pushBtn.textContent = granted ? '✅ Enabled' : '❌ Blocked';
    });
  }

  // Alert preference toggles
  ['rain', 'aqi', 'uv', 'temp', 'iot'].forEach(type => {
    const toggle = $(`alert-${type}`);
    if (toggle && window.NotificationsManager) {
      toggle.addEventListener('change', () => {
        const key = type === 'temp' ? 'temperature' : type === 'iot' ? 'iotOffline' : type;
        NotificationsManager.updateSettings({ [key]: toggle.checked });
      });
    }
  });

  // Alert threshold inputs
  const thresholdBindings = [
    { id: 'thresh-rain', key: 'rain', min: 0, max: 100 },
    { id: 'thresh-aqi', key: 'aqi', min: 0, max: 500 },
    { id: 'thresh-temp', key: 'temperatureHigh', min: 10, max: 60 },
    { id: 'thresh-uv', key: 'uv', min: 0, max: 15 },
  ];
  thresholdBindings.forEach(tb => {
    const el = $(tb.id);
    if (el && window.NotificationsManager) {
      el.addEventListener('change', () => {
        const parsed = parseFloat(el.value);
        if (Number.isNaN(parsed)) return;
        const clamped = clampNum(Math.round(parsed), tb.min, tb.max);
        el.value = clamped;
        NotificationsManager.updateSettings({ thresholds: { [tb.key]: clamped } });
        if (state.iotData) NotificationsManager.checkThresholds(state.iotData);
        const statusEl = $('thresh-save-status');
        if (statusEl) {
          statusEl.textContent = '✓ Saved';
          setTimeout(() => { if ($('thresh-save-status')) $('thresh-save-status').textContent = ''; }, 1500);
        }
      });
    }
  });
}

// ── Demo Mode ──────────────────────────────────────────────
function toggleDemoMode(enabled) {
  state.demoMode = enabled;
  const banner = $('demo-banner');
  if (banner) banner.classList.toggle('hidden', !enabled);
  if (enabled) {
    if (!state.demoScenario) state.demoScenario = 'rain_event';
    applyDemoScenario();
  } else {
    // Restore real data
    if (state.iotData) {
      renderCurrentWeather(state.iotData);
      if (state.currentPage === 'sensors') renderSensorsPage();
      if (state.currentPage === 'map') renderMapPage();
      if (state.currentPage === 'intelligence') renderIntelligencePage();
    }
  }
}

function applyDemoScenario() {
  if (!state.demoScenario) return;
  const scenario = MockData.getDemoScenario(state.demoScenario);

  const bannerLabel = $('demo-scenario-label');
  if (bannerLabel) bannerLabel.textContent = `${scenario.label} Simulation`;

  if (scenario.current) {
    const demoIoT = {
      ...state.iotData,
      status: 'connected',
      current: { ...state.iotData?.current, ...scenario.current },
    };
    renderCurrentWeather(demoIoT);
    if (state.currentPage === 'sensors') renderSensorsPage();
    if (state.currentPage === 'map') renderMapPage();
  }
}

// ── Notifications ──────────────────────────────────────────
function setupNotifications() {
  if (!window.NotificationsManager) return;

  // Load initial notifications
  API.getNotifications().then(notifs => {
    NotificationsManager.init(notifs);
  });

  // Listen for updates
  NotificationsManager.onUpdate((notifications, unread) => {
    const badge = $('notif-unread-badge');
    const dot = $('notif-dot');
    if (badge) {
      badge.textContent = unread > 9 ? '9+' : unread;
      badge.style.display = unread > 0 ? '' : 'none';
    }
    if (dot) dot.style.display = unread > 0 ? '' : 'none';
    renderNotificationList(notifications);
  });
}

function renderNotificationList(notifications) {
  const list = $('notif-list');
  if (!list) return;

  const filter = state.notifFilter || 'all';
  const filtered = filter === 'all' ? notifications
    : notifications.filter(n => n.category === filter);

  if (filtered.length === 0) {
    list.innerHTML = `
      <div class="notif-empty">
        <div class="notif-empty-icon">🔔</div>
        <p>No ${filter === 'all' ? '' : filter + ' '}notifications</p>
      </div>`;
    return;
  }

  list.innerHTML = filtered.map(n => `
    <div class="notif-item ${n.read ? '' : 'unread'}" data-notif-id="${n.id}" role="listitem">
      <div class="notif-item-icon">${renderMeasureIcon(n.title, n.icon, 'sm')}</div>
      <div class="notif-item-body">
        <div class="notif-item-title">${n.title}</div>
        <div class="notif-item-msg">${n.message}</div>
        <div class="notif-item-time">${timeAgo(n.time)}</div>
      </div>
    </div>`).join('');

  list.querySelectorAll('.notif-item').forEach(item => {
    item.addEventListener('click', () => {
      if (window.NotificationsManager) NotificationsManager.markRead(+item.dataset.notifId);
      item.classList.remove('unread');
    });
  });
}

function toggleNotifPanel() {
  state.notifPanelOpen = !state.notifPanelOpen;
  const panel = $('notif-panel');
  if (panel) panel.classList.toggle('open', state.notifPanelOpen);
}

// ── AI Assistant ───────────────────────────────────────────
function escapeAssistantHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatAssistantAnswer(text) {
  return escapeAssistantHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n/g, '<br>');
}

async function updateAssistantEngineLabel() {
  const lbl = $('assistant-engine-label');
  if (!lbl) return;
  if (state.llmConfig && state.llmConfig.provider && state.llmConfig.provider !== 'auto') {
    const model = state.llmConfig.model || 'default';
    lbl.textContent = `${state.llmConfig.provider.toUpperCase()} (${model}) • Live IoT`;
    return;
  }
  if (API.getAssistantStatus) {
    const st = await API.getAssistantStatus();
    if (st && st.label) {
      lbl.textContent = `${st.label} • Live IoT`;
    }
  }
}

function setupAssistant() {
  const fab = $('assistant-fab');
  const panel = $('assistant-panel');
  const close = $('assistant-close');
  const clearBtn = $('assistant-clear');
  const input = $('assistant-input');
  const send = $('assistant-send');

  if (!fab) return;

  updateAssistantEngineLabel();

  fab.addEventListener('click', () => {
    state.assistantPanelOpen = !state.assistantPanelOpen;
    panel?.classList.toggle('open', state.assistantPanelOpen);
    if (state.assistantPanelOpen) input?.focus();
  });

  if (close) close.addEventListener('click', () => {
    state.assistantPanelOpen = false;
    panel?.classList.remove('open');
  });

  if (clearBtn) clearBtn.addEventListener('click', () => {
    state.assistantHistory = [];
    const messages = $('assistant-messages');
    if (messages) {
      messages.innerHTML = `<div class="assistant-msg bot">Conversation cleared. Ask me anything about live sensor readings, ML forecasts, comfort scores, or station health! 🌦️</div>`;
    }
  });

  const submitQuery = async (rawQuery) => {
    const query = (rawQuery ?? input?.value ?? '').trim();
    if (!query) return;
    if (input) input.value = '';
    appendAssistantMessage(query, 'user');
    appendAssistantMessage('Analyzing live telemetry & ML models…', 'bot typing');

    try {
      const response = await API.askAssistant(query, state.iotData, state.aiPrediction, {
        history: state.assistantHistory,
        externalWeather: state.externalWeather,
        llmConfig: state.llmConfig,
      });
      removeTypingMessage();
      state.assistantHistory.push({ role: 'user', content: query, topic: response.topic || null });
      state.assistantHistory.push({ role: 'assistant', content: response.answer, topic: response.topic || null });
      if (state.assistantHistory.length > 16) {
        state.assistantHistory = state.assistantHistory.slice(-16);
      }
      if (response.engine) {
        const lbl = $('assistant-engine-label');
        if (lbl) lbl.textContent = `${response.engine} • Live IoT`;
      }
      appendAssistantBotMessage(response, submitQuery);
    } catch {
      removeTypingMessage();
      appendAssistantMessage('Sorry, I couldn\'t process that. Please try again.', 'bot');
    }
  };

  if (send) send.addEventListener('click', () => submitQuery());
  if (input) input.addEventListener('keydown', e => { if (e.key === 'Enter') submitQuery(); });

  // Suggestion chips
  const suggestions = document.querySelectorAll('.suggestion-chip');
  suggestions.forEach(chip => {
    chip.addEventListener('click', () => {
      submitQuery(chip.dataset.query);
      state.assistantPanelOpen = true;
      panel?.classList.add('open');
    });
  });
}

function appendAssistantMessage(text, cls) {
  const messages = $('assistant-messages');
  if (!messages) return;
  const div = document.createElement('div');
  div.className = `assistant-msg ${cls}`;
  div.textContent = text;
  if (cls.includes('typing')) div.dataset.typing = 'true';
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
}

function appendAssistantBotMessage(response, onFollowUp) {
  const messages = $('assistant-messages');
  if (!messages) return;

  const sourceBadgeColors = {
    'LIVE IoT': 'background:#10B981;color:white',
    'AI PREDICTED': 'background:#8B5CF6;color:white',
    'AI Predicted': 'background:#8B5CF6;color:white',
    'EXTERNAL': 'background:#F59E0B;color:white',
    'ANALYTICS': 'background:#0EA5E9;color:white',
    'FRONTEND CONTEXT': 'background:#64748B;color:white',
  };

  const div = document.createElement('div');
  div.className = 'assistant-msg bot';
  const engineName = response.engine || 'WeatherIQ NLU + ML';

  div.innerHTML = `
    <div>${formatAssistantAnswer(response.answer)}</div>
    ${response.sources && response.sources.length > 0 ? `
    <div class="assistant-sources">
      ${response.sources.map(s => `
        <div class="assistant-source-item">
          <span>${escapeAssistantHtml(s.label)}: <strong>${escapeAssistantHtml(s.value)}</strong></span>
          <span class="assistant-source-badge" style="${sourceBadgeColors[s.source] || 'background:var(--border);color:var(--text-2)'}">${escapeAssistantHtml(s.source)}</span>
        </div>`).join('')}
    </div>` : ''}
    <div class="assistant-meta">
      <span class="assistant-confidence">Confidence: ${Number(response.confidence || 0)}%</span>
      <span class="assistant-engine-badge">${escapeAssistantHtml(engineName)}</span>
    </div>
    ${Array.isArray(response.suggestedFollowUps) && response.suggestedFollowUps.length > 0 ? `
    <div class="assistant-followups">
      ${response.suggestedFollowUps.map(q => `<button type="button" class="assistant-followup-chip">${escapeAssistantHtml(q)}</button>`).join('')}
    </div>` : ''}`;

  if (onFollowUp) {
    div.querySelectorAll('.assistant-followup-chip').forEach(btn => {
      btn.addEventListener('click', () => onFollowUp(btn.textContent));
    });
  }

  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
}

function removeTypingMessage() {
  const messages = $('assistant-messages');
  if (!messages) return;
  const typing = messages.querySelector('[data-typing="true"]');
  if (typing) typing.remove();
}

// ── PWA Setup ──────────────────────────────────────────────
function setupPWA() {
  if (!window.PWAManager) return;
  PWAManager.init();

  PWAManager.onInstallable(canInstall => {
    const bar = $('pwa-install-bar');
    if (bar) bar.classList.toggle('hidden', !canInstall);
  });

  PWAManager.onOffline(() => {
    const banner = $('offline-banner');
    if (banner) banner.classList.remove('hidden');
  });

  PWAManager.onOnline(() => {
    const banner = $('offline-banner');
    if (banner) banner.classList.add('hidden');
    // Refresh data on reconnection
    loadIoTData().then(data => { if (data) loadAIPrediction(); });
  });

  const installBtn = $('btn-pwa-install');
  const dismissBtn = $('btn-pwa-dismiss');
  const installBar = $('pwa-install-bar');

  if (installBtn) installBtn.addEventListener('click', () => PWAManager.promptInstall());
  if (dismissBtn) dismissBtn.addEventListener('click', () => {
    if (installBar) installBar.classList.add('hidden');
  });
}

// ── Export wiring ──────────────────────────────────────────
async function getExportHistory(range) {
  if (state.historicalData && state.analyticsRange === range && state.historicalData.length > 0) {
    return state.historicalData;
  }
  try {
    const hist = await API.getHistoricalData(range);
    if (Array.isArray(hist) && hist.length > 0) return hist;
  } catch {}
  return state.iotData?.history || [];
}

function setupExport() {
  if (!window.DataExporter) return;

  const exportCsv = $('export-csv');
  const exportJson = $('export-json');
  const exportPdf = $('export-pdf');

  if (exportCsv) exportCsv.addEventListener('click', async () => {
    const hist = await getExportHistory(state.exportRange);
    DataExporter.historyToCSV(hist, `weatheriq-history-${state.exportRange}.csv`);
  });

  if (exportJson) exportJson.addEventListener('click', async () => {
    const hist = await getExportHistory(state.exportRange);
    const iotSnapshot = state.iotData ? { ...state.iotData, history: hist } : null;
    DataExporter.exportFullPackage(iotSnapshot, state.aiPrediction, state.externalWeather);
  });

  if (exportPdf) exportPdf.addEventListener('click', () => {
    DataExporter.exportPDF(state.iotData, state.aiPrediction);
  });
}

// ── Helper states ──────────────────────────────────────────
function renderSkeletonState(message) {
  return `<div class="state-card"><div class="spinner"></div><div class="state-msg">${message}</div></div>`;
}

function renderLoadingGrid(count) {
  return Array.from({ length: count }, () =>
    `<div class="skeleton skel-block" style="height:160px;border-radius:12px"></div>`
  ).join('');
}

// ── IoT polling ────────────────────────────────────────────
function stopIoTPolling() {
  if (state.iotPollingTimer) {
    clearInterval(state.iotPollingTimer);
    state.iotPollingTimer = null;
  }
}

function startIoTPolling() {
  stopIoTPolling();
  if (!state.autoRefresh) return;
  state.iotPollingTimer = setInterval(async () => {
    if (state.demoMode) return;
    try {
      const data = await API.getIoTData();
      state.iotData = data;
      renderCurrentWeather(data);
      if (state.currentPage === 'sensors') renderSensorsPage();
      if (state.currentPage === 'map') renderMapPage();
      if (state.currentPage === 'intelligence') renderIntelligencePage();

      // Check alert thresholds
      if (window.NotificationsManager) NotificationsManager.checkThresholds(data);
    } catch { /* keep showing last known data */ }
  }, 5_000);
}

function setupPolling() {
  // Update relative time every 5 seconds
  setInterval(() => {
    if (state.iotData?.lastUpdate) {
      const el = $('iot-update-time');
      if (el) el.textContent = timeAgo(state.iotData.lastUpdate);
      updateLastUpdatedChip();
    }
  }, 5_000);

  // Refresh Sun & Moon orbital widget every 60 seconds
  setInterval(() => {
    updateSunMoonWidget(state.iotData);
  }, 60_000);

  if (state.autoRefresh) {
    startIoTPolling();
  }
}

// ── Event listeners ────────────────────────────────────────
function setupEventListeners() {
  // Sidebar nav items
  $$('.nav-item[data-page]').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      navigateTo(item.dataset.page);
      closeSidebarOnMobile();
    });
  });

  // Mobile bottom nav
  $$('.mobile-nav-item[data-page]').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      navigateTo(item.dataset.page);
    });
  });

  // Sidebar toggle
  const toggle = $('sidebar-toggle');
  const sidebar = $('sidebar');
  const overlay = $('sidebar-overlay');

  if (toggle) toggle.addEventListener('click', () => {
    const open = sidebar.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open);
    overlay.classList.toggle('show', open);
  });

  if (overlay) overlay.addEventListener('click', closeSidebarOnMobile);

  // Theme toggle
  const themeBtn = $('theme-toggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  // Notification button
  const notifBtn = $('notification-btn');
  if (notifBtn) notifBtn.addEventListener('click', () => toggleNotifPanel());

  const notifClose = $('notif-close');
  if (notifClose) notifClose.addEventListener('click', () => {
    state.notifPanelOpen = false;
    $('notif-panel')?.classList.remove('open');
  });

  const notifMarkAll = $('notif-mark-all');
  if (notifMarkAll && window.NotificationsManager) {
    notifMarkAll.addEventListener('click', () => NotificationsManager.markAllRead());
  }

  // Notification filter buttons
  const filterRow = $('notif-filter-row');
  if (filterRow) {
    filterRow.querySelectorAll('.notif-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        filterRow.querySelectorAll('.notif-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.notifFilter = btn.dataset.filter;
        renderNotificationList(window.NotificationsManager ? NotificationsManager.getAll() : []);
      });
    });
  }

  // Location refresh (header & sidebar sync footer)
  const triggerRefresh = async (btn) => {
    if (btn) btn.style.animation = 'spin 1s linear infinite';
    if (state.autoLocation) await requestBrowserLocation();
    await Promise.allSettled([loadIoTData(), loadAIPrediction()]);
    if (btn) btn.style.animation = '';
  };
  const refreshBtn = $('location-refresh');
  if (refreshBtn) refreshBtn.addEventListener('click', () => triggerRefresh(refreshBtn));

  const sideSyncBtn = $('sidebar-sync-btn');
  if (sideSyncBtn) {
    sideSyncBtn.addEventListener('click', () => triggerRefresh(sideSyncBtn.querySelector('svg')));
  }

  // Topbar search trigger focuses search input cleanly
  const topbarSearchTrigger = $('topbar-search-trigger');
  if (topbarSearchTrigger) {
    topbarSearchTrigger.addEventListener('click', () => {
      const inp = $('topbar-search-input');
      if (inp) inp.focus();
      else navigateTo('search');
    });
  }

  // Topbar Download App button (triggers PWA prompt or shows install banner)
  const downloadAppBtn = $('topbar-download-btn');
  if (downloadAppBtn) {
    downloadAppBtn.addEventListener('click', async () => {
      if (window.PWAManager) {
        const installed = await PWAManager.promptInstall();
        if (installed) return;
      }
      const bar = $('pwa-install-bar');
      if (bar) bar.classList.remove('hidden');
    });
  }

  // Live Conditions / Sun & Moon compact right-card tabs
  document.querySelectorAll('[data-lc-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.lcTab;
      document.querySelectorAll('[data-lc-tab]').forEach(b => {
        const active = b.dataset.lcTab === targetTab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.bento-lc-panel').forEach(panel => {
        panel.classList.toggle('active', panel.id === `lc-panel-${targetTab}`);
      });
      if (targetTab === 'celestial') {
        updateSunMoonWidget(state.iotData);
      } else if (state.iotData) {
        renderBentoLiveConditions(state.iotData);
      }
    });
  });

  // Wind map card keyboard support
  const windMapCard = $('wind-map-card');
  if (windMapCard) {
    windMapCard.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateTo('map');
      }
    });
  }

  // Modal close
  const modalClose = $('modal-close');
  if (modalClose) modalClose.addEventListener('click', closeModal);

  const modalOverlay = $('modal-overlay');
  if (modalOverlay) modalOverlay.addEventListener('click', e => {
    if (e.target === modalOverlay) closeModal();
  });

  // Keyboard: Escape closes modal/panels
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeModal();
      if (state.notifPanelOpen) { state.notifPanelOpen = false; $('notif-panel')?.classList.remove('open'); }
      if (state.assistantPanelOpen) { state.assistantPanelOpen = false; $('assistant-panel')?.classList.remove('open'); }
    }
  });

  // Topbar search with debounce
  const topbarInput = $('topbar-search-input');
  if (topbarInput) {
    topbarInput.addEventListener('input', () => {
      const q = topbarInput.value.trim();
      clearTimeout(state.searchDebounce);
      if (q.length < 2) {
        $('topbar-search-dropdown')?.classList.remove('visible');
        return;
      }
      state.searchDebounce = setTimeout(async () => {
        const results = await API.searchLocations(q);
        renderTopbarSearchDropdown(results);
      }, 300);
    });

    topbarInput.addEventListener('blur', () => {
      setTimeout(() => $('topbar-search-dropdown')?.classList.remove('visible'), 200);
    });
  }

  // Search page input
  const searchPageInput = $('search-page-input');
  if (searchPageInput) {
    searchPageInput.addEventListener('input', () => {
      const q = searchPageInput.value.trim();
      const hint = $('search-page-hint');
      clearTimeout(state.searchDebounce);

      if (q.length < 2) {
        const res = $('search-page-results');
        if (res) res.innerHTML = '';
        if (hint) hint.style.display = '';
        return;
      }
      if (hint) hint.style.display = 'none';

      state.searchDebounce = setTimeout(async () => {
        const results = await API.searchLocations(q);
        renderSearchResults(results, 'search-page-results');
      }, 300);
    });
  }

  // Time range selector (analytics)
  const rangeSelector = $('time-range-selector');
  if (rangeSelector) {
    rangeSelector.querySelectorAll('.trn-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        rangeSelector.querySelectorAll('.trn-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.analyticsRange = btn.dataset.range;
        loadHistoricalData(state.analyticsRange);
      });
    });
  }

  // Sensor selector (analytics)
  const sensorSelect = $('analytics-sensor-select');
  if (sensorSelect) {
    sensorSelect.querySelectorAll('.sensor-select-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        sensorSelect.querySelectorAll('.sensor-select-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.analyticsSensor = btn.dataset.sensor;
        loadHistoricalData(state.analyticsRange);
      });
    });
  }

  // Export range selector
  const exportRange = $('export-range-selector');
  if (exportRange) {
    exportRange.querySelectorAll('.trn-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        exportRange.querySelectorAll('.trn-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.exportRange = btn.dataset.exportRange;
      });
    });
  }

  // Demo banner close
  const demoBannerClose = $('demo-banner-close');
  if (demoBannerClose) demoBannerClose.addEventListener('click', () => {
    toggleDemoMode(false);
    const demoToggle = $('demo-toggle');
    if (demoToggle) demoToggle.checked = false;
  });
}

function closeSidebarOnMobile() {
  const sidebar = $('sidebar');
  const overlay = $('sidebar-overlay');
  const toggle = $('sidebar-toggle');
  if (sidebar) sidebar.classList.remove('open');
  if (overlay) overlay.classList.remove('show');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

// ── Data loading ───────────────────────────────────────────
async function loadIoTData() {
  try {
    const data = await API.getIoTData();
    state.iotData = data;
    state.lastUpdatedAt = new Date();
    renderCurrentWeather(data);
    if (state.currentPage === 'sensors') renderSensorsPage();
    if (state.currentPage === 'map') renderMapPage();
    if (state.currentPage === 'intelligence') renderIntelligencePage();
    return data;
  } catch {
    renderCurrentWeatherError();
  }
}

async function loadAIPrediction() {
  try {
    const data = await API.getAIPrediction();
    state.aiPrediction = data;
    renderMainTempChart(data);
    renderBentoHourly(data);
    renderBentoDaily(data);
    const blurb = $('hero-ai-blurb');
    if (blurb && data.summary) blurb.textContent = data.summary;
    if (data.daily?.[0]) {
      setText('cw-high', `${Math.round(data.daily[0].high)}°`);
      setText('cw-low', `${Math.round(data.daily[0].low)}°`);
    }
    if (data.tomorrow) {
      updateTomorrowCard(data.tomorrow);
    } else if (data.daily && data.daily.length > 1) {
      updateTomorrowCard(data.daily[1]);
    }
    if (state.currentPage === 'forecast') renderForecastPage();
    return data;
  } catch {
    renderBentoHourly(null);
    renderBentoDaily(null);
    renderAIError();
  }
}

// ── Initialise ─────────────────────────────────────────────
async function init() {
  // Apply saved theme immediately
  applyTheme(state.theme);

  // Render immediate Sun/Moon calculation before data completes
  updateSunMoonWidget(null);

  // Preload weather card assets for seamless transitions
  preloadCardImages();

  // Load saved & recent locations & paint initial matte hero frame immediately
  loadSavedLocations();
  loadRecentSearches();
  renderRecentSearches();
  renderLocation(getActiveCoordinates());
  updateWeatherCardAnimation('cloudy');
  renderBentoHourly(null);
  renderBentoDaily(null);

  // Setup PWA
  setupPWA();

  // Setup Notifications
  setupNotifications();

  // Setup AI Assistant
  setupAssistant();

  // Setup Export
  setupExport();

  // Wire up all event listeners immediately so buttons work while data loads
  setupEventListeners();

  // Fetch data in parallel (and optional browser GPS override)
  const tasks = [loadIoTData(), loadAIPrediction(), refreshRecentSearchesLive()];
  if (state.autoLocation) tasks.push(requestBrowserLocation());
  await Promise.allSettled(tasks);

  state.isLoading = false;

  // Start background polling
  setupPolling();

  // Re-render Lucide icons after all dynamic content
  if (window.lucide) refreshIcons();
}

// ── Boot ───────────────────────────────────────────────────
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
window.runTemporaryPrediction = function() {
  if (!state.iotData || !state.iotData.current) return;
  const current = state.iotData.current;
  
  // Create an overlay
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.6); z-index: 9999; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(4px); animation: fadeIn 0.3s ease;';
  
  // Logic
  let predTitle = "Weather Stable";
  let predDesc = "Based on the last IoT readings, conditions remain stable for the next hour.";
  let color = "#10B981"; // Green
  
  if (current.pressure < 1010 && current.humidity > 70) {
    predTitle = "High Rain Probability";
    predDesc = "Pressure is dropping with high humidity. Expect rain shortly.";
    color = "#3B82F6";
  } else if (current.temperature > 30 && current.uvIndex > 6) {
    predTitle = "Intense Heat Warning";
    predDesc = "High temperature and UV detected. Stay hydrated.";
    color = "#EF4444";
  } else if (current.windSpeed > 15) {
    predTitle = "Breezy Conditions";
    predDesc = "Wind speed is elevated. It will remain breezy.";
    color = "#F59E0B";
  }
  
  overlay.innerHTML = `
    <div style="background: var(--surface); padding: 32px; border-radius: 24px; max-width: 400px; width: 90%; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.3); border: 2px solid ${color}44;">
      <div style="width: 64px; height: 64px; border-radius: 50%; background: ${color}22; color: ${color}; display: flex; align-items: center; justify-content: center; font-size: 2rem; margin: 0 auto 16px;">
        <i data-lucide="zap"></i>
      </div>
      <h3 style="color: var(--text-1); font-size: 1.5rem; margin-bottom: 8px;">${predTitle}</h3>
      <p style="color: var(--text-2); font-size: 0.95rem; line-height: 1.5; margin-bottom: 24px;">
        ${predDesc}
        <br><br>
        <small style="color: var(--text-3); display: block;">Generated live from IoT Sensor: T:${current.temperature}°C, H:${current.humidity}%, P:${current.pressure}hPa</small>
      </p>
      <div style="display: flex; gap: 8px; justify-content: center;">
        <span class="badge badge-iot" style="font-size: 0.7rem; background: rgba(144, 202, 249, 0.15); color: #90CAF9;">⚡ LIVE IoT DATA</span>
        <span class="badge badge-ai" style="font-size: 0.7rem; background: rgba(16, 185, 129, 0.15); color: #10B981;">✨ AI ANALYSIS</span>
      </div>
    </div>
  `;
  
  document.body.appendChild(overlay);
  if (window.lucide) lucide.createIcons({root: overlay});
  
  // Close after 5 seconds
  setTimeout(() => {
    overlay.style.opacity = '0';
    overlay.style.transition = 'opacity 0.3s ease';
    setTimeout(() => overlay.remove(), 300);
  }, 5000);
  
  overlay.onclick = () => overlay.remove();
};

window.showCelestialDetails = function() {
  const coords = getActiveCoordinates();
  const now = new Date();
  const m = getCelestialMetrics(now, coords.lat, coords.lng);

  const headerHtml = `
    <div style="display:flex;align-items:center;gap:12px;">
      <div style="width:40px;height:40px;border-radius:12px;background:var(--primary-light);color:var(--primary);display:flex;align-items:center;justify-content:center;">
        <i data-lucide="globe" style="width:24px;height:24px;"></i>
      </div>
      <div>
        <h2 style="font-size:1.1rem;font-weight:600;margin:0;color:var(--text-1);">Celestial Details</h2>
        <div style="font-size:0.8rem;color:var(--text-3);">${escapeAssistantHtml(coords.city)} (${Number(coords.lat).toFixed(2)}°N, ${Number(coords.lng).toFixed(2)}°E)</div>
      </div>
    </div>
`;

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:24px;padding-top:10px;">
      <!-- Sun Section -->
      <div style="background:var(--surface-2);border-radius:16px;padding:16px;border:1px solid rgba(255,167,38,0.2);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <div style="display:flex;align-items:center;gap:8px;color:#FFA726;font-weight:600;">
            <i data-lucide="sun"></i> Solar Tracking
          </div>
          <span style="font-size:0.75rem;color:var(--text-3)">Az ${m.solarPos.azimuth.toFixed(1)}° ${m.sunDir} · El ${m.solarPos.elevation.toFixed(1)}°</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Sunrise</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.sunriseStr}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Sunset</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.sunsetStr}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Solar Noon</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.solarNoonStr}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Day Length</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.dayLengthStr}</div>
          </div>
        </div>
      </div>

      <!-- Moon Section -->
      <div style="background:var(--surface-2);border-radius:16px;padding:16px;border:1px solid rgba(144,202,249,0.2);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <div style="display:flex;align-items:center;gap:8px;color:#90CAF9;font-weight:600;">
            <i data-lucide="moon"></i> Lunar Tracking
          </div>
          <span style="font-size:0.75rem;color:var(--text-3)">Az ${m.moonPos.azimuth.toFixed(1)}° ${m.moonDir} · El ${m.moonPos.elevation.toFixed(1)}°</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Moon Phase</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.phaseName}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Illumination</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.illuminationPct}% <span style="font-size:0.75rem;color:var(--text-3)">(Day ${m.ageDays})</span></div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Est. Moonrise</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.moonriseStr}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-3);">Est. Moonset</div>
            <div style="font-weight:600;color:var(--text-1);font-size:1.1rem;">${m.moonsetStr}</div>
          </div>
        </div>
      </div>
    </div>
`;

  document.getElementById('modal-header').innerHTML = headerHtml;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-overlay').classList.add('open');
  document.body.style.overflow = 'hidden';
  if (window.lucide) refreshIcons();
};

function updateWeatherCardAnimation(condition) {
  const card = document.getElementById('current-weather-card');
  if (card) {
    card.classList.remove('bg-sunset', 'bg-sky', 'bg-rain', 'bg-clear', 'bg-clouds', 'bg-fog');
    const cond = (condition || '').toLowerCase();
    if (cond.includes('sun') || cond.includes('clear') || cond === 'partly_cloudy') {
      card.classList.add('bg-clear');
    } else if (cond.includes('rain') || cond.includes('drizzle') || cond.includes('thunder') || cond.includes('shower')) {
      card.classList.add('bg-rain');
    } else if (cond.includes('fog') || cond.includes('mist')) {
      card.classList.add('bg-fog');
    } else {
      card.classList.add('bg-clouds');
    }
  }
}


// ── Optimized Weather Card Background & Animation Engine ───────────────────
const cardImageCache = new Map();

function preloadCardImages() {
  const images = [
    'images/hero/hero-stormy.jpg',
    'images/hero/hero-clear.jpg',
    'images/hero/hero-night.jpg',
    'images/Tommorow prediction/cloudy.png',
    'images/Tommorow prediction/sunnny.png',
    'images/Tommorow prediction/Rainy.png',
    'images/Tommorow prediction/Foggy.png',
    'images/Tommorow prediction/Stromy.png',
    'images/Tommorow prediction/Snnoye.png',
    'images/Tommorow prediction/Windy.png'
  ];
  images.forEach(src => {
    const img = new Image();
    img.src = src;
    cardImageCache.set(src, img);
  });
}

function loadCardBackgroundImage(card, imageUrl) {
  if (!card) return;
  const overlay = 'linear-gradient(95deg, rgba(16, 17, 20, 0.90) 0%, rgba(16, 17, 20, 0.56) 48%, rgba(16, 17, 20, 0.30) 100%), ';
  const cached = cardImageCache.get(imageUrl);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    card.style.backgroundImage = `${overlay}url('${imageUrl}')`;
    card.style.backgroundSize = 'cover';
    card.style.backgroundPosition = 'center';
    card.classList.remove('skeleton');
    return;
  }

  card.style.backgroundImage = `${overlay}url('${imageUrl}')`;
  card.style.backgroundSize = 'cover';
  card.style.backgroundPosition = 'center';
  const img = new Image();
  img.onload = () => {
    cardImageCache.set(imageUrl, img);
  };
  img.src = imageUrl;
}

function updateWeatherCardAnimation(condition) {
  const card = document.getElementById('current-weather-card');
  if (card) {
    card.classList.remove('bg-sunset', 'bg-sky', 'bg-rain', 'bg-clear', 'bg-clouds', 'bg-fog');
    const cond = (condition || '').toLowerCase();
    const coords = getActiveCoordinates();
    const isNight = calculateSolarPosition(new Date(), coords.lat, coords.lng).elevation < -0.833;

    let heroSrc = 'images/hero/hero-stormy.jpg';
    if (cond.includes('rain') || cond.includes('storm') || cond.includes('drizzle') || cond.includes('thunder') || cond.includes('cloudy') || cond.includes('overcast')) {
      heroSrc = 'images/hero/hero-stormy.jpg';
    } else if (isNight) {
      heroSrc = 'images/hero/hero-night.jpg';
    } else if (cond.includes('sun') || cond.includes('clear') || cond === 'partly_cloudy') {
      heroSrc = 'images/hero/hero-clear.jpg';
    }

    loadCardBackgroundImage(card, heroSrc);
  }
}

function updateAqiCardImage(aqi) {
  const card = document.getElementById('aqi-card');
  if (card) {
    let img = 'Under 50 aqi.png';
    if (aqi > 300) img = '300+Aqi.png';
    else if (aqi >= 200) img = 'Between 200-300 Aqi.png';
    else if (aqi >= 150) img = 'Between 150-200 aqi.png';
    else if (aqi >= 100) img = 'Between 100-150 aqi.png';
    else if (aqi >= 50) img = 'between 50-100 aqi.png';

    loadCardBackgroundImage(card, `images/Aqi Condition/${img}`);
  }
}

function updateTomorrowCard(forecastItem) {
  const card = document.getElementById('tomorrow-card');
  if (card && forecastItem) {
    card.classList.remove('bg-sunset', 'bg-sky', 'bg-rain', 'bg-clear', 'bg-clouds', 'bg-fog');
    const cond = (forecastItem.condition || '').toLowerCase();
    
    let img = 'cloudy.png';
    if (cond.includes('sun') || cond.includes('clear') || cond === 'partly_cloudy') img = 'sunnny.png';
    else if (cond.includes('rain') || cond.includes('drizzle') || cond.includes('thunder') || cond.includes('shower')) img = 'Rainy.png';
    else if (cond.includes('fog') || cond.includes('mist')) img = 'Foggy.png';
    else if (cond.includes('storm')) img = 'Stromy.png';
    else if (cond.includes('snow')) img = 'Snnoye.png';
    else if (cond.includes('wind')) img = 'Windy.png';

    loadCardBackgroundImage(card, `images/Tommorow prediction/${img}`);
    
    const tempEl = card.querySelector('.wh-temp');
    const tempVal = forecastItem.tempHigh != null ? forecastItem.tempHigh : (forecastItem.high != null ? forecastItem.high : forecastItem.temperature);
    if (tempEl && tempVal != null) tempEl.textContent = `${Math.round(tempVal)}°C`;
    const condEl = card.querySelector('.wh-condition');
    if (condEl && forecastItem.condition) {
      const condKey = forecastItem.condition.toLowerCase();
      condEl.textContent = (window.WEATHER_CONDITIONS && WEATHER_CONDITIONS[condKey]?.label) || forecastItem.condition;
    }
  }
}

// Chart Resize Observer for responsive recalculation
if (typeof window !== 'undefined' && window.ResizeObserver) {
  const chartWrapper = document.getElementById('main-temp-chart-container');
  if (chartWrapper) {
    let rzTimer;
    new ResizeObserver(() => {
      clearTimeout(rzTimer);
      rzTimer = setTimeout(() => {
        if (state.aiPrediction) renderMainTempChart(state.aiPrediction);
      }, 150);
    }).observe(chartWrapper);
  }
}
