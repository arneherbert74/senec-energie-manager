'use strict';

const Homey = require('homey');
const { TIBBER_APP_ID, TibberPrices } = require('./lib/tibberPrices');

const TIBBER_POLL_MS = 15 * 60 * 1000;
const TIBBER_DEBOUNCE_MS = 2000;

class SenecApp extends Homey.App {

  async onInit() {
    this.batteries = new Set();
    this._initTibber();
    this.log('SenecApp has been initialized');
  }

  /** Tibber-Preise nur zur Anzeige: live per Ereignis, zur Sicherheit alle 15 min neu. */
  _initTibber() {
    const api = this.homey.api.getApiApp(TIBBER_APP_ID);
    this.tibber = new TibberPrices({ api, log: (msg) => this.log(msg) });
    const refreshSoon = () => {
      this.homey.clearTimeout(this._tibberTimer);
      this._tibberTimer = this.homey.setTimeout(() => this.tibber.refresh(), TIBBER_DEBOUNCE_MS);
    };
    api.on('data-update-event', refreshSoon);
    api.on('install', refreshSoon);
    api.on('uninstall', refreshSoon);
    this.homey.setInterval(() => this.tibber.refresh(), TIBBER_POLL_MS);
    this.tibber.refresh();
  }

  /** Daten fuer das Widget Tibber-Preise. */
  getPrices() {
    const prices = this.tibber.get();
    if (!prices) return { available: false };
    const ct = (p) => p && { at: p.at, ct: Math.round(p.total * 1000) / 10, level: p.level };
    return {
      available: true,
      home: prices.home,
      interval: prices.interval,
      current: ct(prices.current),
      lowest: ct(prices.lowest),
      highest: ct(prices.highest),
      prices: prices.prices.map(ct),
    };
  }

  registerBattery(device) {
    this.batteries.add(device);
  }

  unregisterBattery(device) {
    this.batteries.delete(device);
  }

  /** Erstes Speicher-Geraet; die App ist fuer einen Speicher pro Homey gedacht. */
  getBattery() {
    const [first] = this.batteries;
    return first || null;
  }

  /** Daten fuer die Dashboard-Widgets. */
  getDashboard() {
    const battery = this.getBattery();
    if (!battery) return { configured: false };
    const { current, lowest, highest } = this.getPrices();
    return {
      configured: true,
      ...battery.getDashboardState(),
      price: current ? { current: current.ct, lowest: lowest && lowest.ct, highest: highest && highest.ct } : null,
    };
  }

  async startFromWidget() {
    const battery = this.getBattery();
    if (!battery) throw new Error(this.homey.__('errors.no_device'));
    const { charge } = battery.getDashboardState();
    const result = await battery.startCharge({
      targetSoc: charge.defaultTarget, maxMinutes: charge.defaultMinutes,
    }, 'widget');
    if (!result.started) throw new Error(this.homey.__(`errors.${result.reason}`));
    return result;
  }

  async releaseFromWidget() {
    const battery = this.getBattery();
    if (!battery) throw new Error(this.homey.__('errors.no_device'));
    const result = await battery.releaseCharge();
    if (!result.released && result.reason === 'fremde_ladung') {
      throw new Error(this.homey.__('errors.fremde_ladung'));
    }
    return result;
  }

}

module.exports = SenecApp;
