'use strict';

/**
 * Strompreise aus der Tibber-App, nur zur Anzeige. Die App entscheidet nichts danach.
 * Zugriff ueber die App-Schnittstelle der Tibber-App (Berechtigung homey:app:com.tibber):
 * GET /home-devices, GET /home-device-data?deviceId=…, Live-Ereignis 'data-update-event'.
 */

const TIBBER_APP_ID = 'com.tibber';
const HOUR_MS = 60 * 60 * 1000;
// Aeltere Preise braucht keine Anzeige: der Graph zeigt heute und morgen.
const KEEP_PAST_MS = 26 * HOUR_MS;
// Ohne neue Daten so lange zeigen, danach ausblenden statt Veraltetes anzuzeigen.
const STALE_MS = 3 * HOUR_MS;

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function toEntry(p) {
  const at = p ? Date.parse(p.startsAt) : NaN;
  const total = num(p && p.total);
  if (!Number.isFinite(at) || total === null) return null;
  return { at, total, level: typeof p.level === 'string' ? p.level : null };
}

/**
 * Wertet die Antwort von /home-device-data aus.
 * @returns {{current:object|null, lowest:object|null, highest:object|null, prices:object[], interval:number}}
 */
function summarize(data, now = Date.now()) {
  const byTime = new Map();
  for (const list of [data && data.hourlyPrices, data && data.pricesToday]) {
    if (!Array.isArray(list)) continue;
    for (const p of list) {
      const e = toEntry(p);
      if (e && e.at >= now - KEEP_PAST_MS) byTime.set(e.at, e);
    }
  }
  const prices = [...byTime.values()].sort((a, b) => a.at - b.at);

  // Intervall aus den Daten (Stunde oder Viertelstunde), sonst eine Stunde
  let interval = HOUR_MS;
  for (let i = 1; i < prices.length; i++) {
    const d = prices[i].at - prices[i - 1].at;
    if (d > 0 && d < interval) interval = d;
  }

  let current = prices.find((p) => p.at <= now && now < p.at + interval) || null;
  if (!current) {
    const c = toEntry(data && data.currentPrice);
    current = c && c.at <= now && now < c.at + interval ? c : null;
  }

  return {
    current,
    lowest: toEntry(data && data.lowestToday),
    highest: toEntry(data && data.highestToday),
    prices,
    interval,
  };
}

class TibberPrices {

  /**
   * @param {object} opts
   * @param {object} opts.api  ApiApp der Tibber-App: get(path), getInstalled()
   * @param {function} [opts.now]
   * @param {function} [opts.log]
   */
  constructor({ api, now = Date.now, log = () => {} }) {
    this.api = api;
    this.now = now;
    this.log = log;
    this.data = null;
    this.fetchedAt = 0;
    this.installed = false;
  }

  /** Holt die Preise neu. Fehler werden geloggt, die Anzeige blendet dann nach STALE_MS aus. */
  async refresh() {
    try {
      this.installed = await this.api.getInstalled();
      if (!this.installed) {
        this.data = null;
        return;
      }
      const homes = await this.api.get('/home-devices');
      const home = Array.isArray(homes) ? homes[0] : null;
      if (!home || !home.id) {
        this.data = null;
        return;
      }
      const raw = await this.api.get(`/home-device-data?deviceId=${encodeURIComponent(home.id)}`);
      this.data = { home: home.name || null, raw };
      this.fetchedAt = this.now();
    } catch (err) {
      this.log(`Tibber-Preise nicht lesbar: ${err.message}`);
    }
  }

  /** Aufbereitete Preise oder null (keine Tibber-App, keine Daten, zu alt). */
  get() {
    if (!this.data || this.now() - this.fetchedAt > STALE_MS) return null;
    return { home: this.data.home, ...summarize(this.data.raw, this.now()) };
  }

}

module.exports = {
  TIBBER_APP_ID, TibberPrices, summarize,
};
