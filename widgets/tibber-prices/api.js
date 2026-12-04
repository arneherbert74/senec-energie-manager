'use strict';

module.exports = {
  async getPrices({ homey }) {
    return homey.app.getPrices();
  },
};
