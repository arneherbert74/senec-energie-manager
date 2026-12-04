'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { TibberPrices, summarize } = require('../lib/tibberPrices');

const H = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-04T06:20:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
const price = (ms, total, level = 'NORMAL') => ({
  total, energy: total * 0.7, tax: total * 0.3, startsAt: iso(ms), level,
});
const start = Date.parse('2026-12-03T23:00:00.000Z');

// Aufbau wie am 04.12.2026 von der Tibber-App gelesen
const data = {
  currentPrice: price(start + 7 * H, 0.8794, 'VERY_EXPENSIVE'),
  lowestToday: price(start + 3 * H, 0.5076, 'CHEAP'),
  highestToday: price(start + 16 * H, 1.0471, 'VERY_EXPENSIVE'),
  pricesToday: Array.from({ length: 24 }, (_, i) => price(start + i * H, 0.5 + i / 100)),
  hourlyPrices: [
    price(start - 48 * H, 0.3),
    ...Array.from({ length: 24 }, (_, i) => price(start + i * H, 0.5 + i / 100)),
  ],
};

describe('summarize', () => {
  test('aktueller Preis, Tagesextreme und Liste ohne Altes', () => {
    const s = summarize(data, NOW);
    assert.ok(Math.abs(s.current.total - 0.57) < 1e-9);
    assert.equal(s.current.at, start + 7 * H);
    assert.equal(s.lowest.total, 0.5076);
    assert.equal(s.highest.total, 1.0471);
    assert.equal(s.prices.length, 24);
    assert.equal(s.interval, H);
  });

  test('Viertelstunden werden erkannt', () => {
    const q = Array.from({ length: 8 }, (_, i) => price(NOW - 30 * 60000 + i * 15 * 60000, 0.3));
    const s = summarize({ pricesToday: q }, NOW);
    assert.equal(s.interval, 15 * 60000);
    assert.equal(s.current.at, NOW - 30 * 60000 + 30 * 60000);
  });

  test('ohne passende Stunde kein aktueller Preis, kaputte Eintraege fallen weg', () => {
    const s = summarize({ pricesToday: [{ startsAt: 'x', total: 1 }, price(NOW - 5 * H, 'a')] }, NOW);
    assert.equal(s.current, null);
    assert.equal(s.prices.length, 0);
    assert.deepEqual(summarize(null, NOW).prices, []);
  });
});

function fakeApi({ installed = true, homes = [{ id: 'h1', name: 'Zuhause' }], fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async getInstalled() {
      return installed;
    },
    async get(path) {
      calls.push(path);
      if (fail) throw new Error('weg');
      if (path === '/home-devices') return homes;
      return data;
    },
  };
}

describe('TibberPrices', () => {
  test('liest das erste Zuhause', async () => {
    const api = fakeApi();
    const t = new TibberPrices({ api, now: () => NOW });
    await t.refresh();
    assert.deepEqual(api.calls, ['/home-devices', '/home-device-data?deviceId=h1']);
    const p = t.get();
    assert.equal(p.home, 'Zuhause');
    assert.equal(p.highest.total, 1.0471);
  });

  test('ohne Tibber-App oder ohne Zuhause: nichts', async () => {
    const t1 = new TibberPrices({ api: fakeApi({ installed: false }), now: () => NOW });
    await t1.refresh();
    assert.equal(t1.get(), null);
    const t2 = new TibberPrices({ api: fakeApi({ homes: [] }), now: () => NOW });
    await t2.refresh();
    assert.equal(t2.get(), null);
  });

  test('Fehler behalten alte Daten, nach 3 Stunden ausgeblendet', async () => {
    let now = NOW;
    const logs = [];
    const t = new TibberPrices({ api: fakeApi(), now: () => now, log: (m) => logs.push(m) });
    await t.refresh();
    t.api = fakeApi({ fail: true });
    now += 60 * 60 * 1000;
    await t.refresh();
    assert.ok(t.get());
    assert.match(logs[0], /nicht lesbar/);
    now += 2 * H + 1000;
    assert.equal(t.get(), null);
  });
});
