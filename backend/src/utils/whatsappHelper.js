// Backwards-compatible wrapper. New code should use services/whatsapp.js directly.
const { notifyManager } = require('../services/whatsapp');

async function triggerWhatsAppNotification(itemName, remaining, threshold, customMessage = null) {
  const message = customMessage ||
    `📦 *Low stock*\n${itemName}: ${remaining} left (reorder point ${threshold}).`;
  return notifyManager(message, { urgent: Boolean(customMessage) });
}

module.exports = { triggerWhatsAppNotification };
