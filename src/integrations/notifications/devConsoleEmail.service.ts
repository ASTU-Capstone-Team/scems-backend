import type { EmailMessage, NotificationAdapter } from './notification.interface.js';

/**
 * Safe development/test fallback adapter when SMTP credentials are not configured.
 * Logs metadata only (avoids printing sensitive token URLs in production logs).
 */
export class DevConsoleEmailAdapter implements NotificationAdapter {
  async sendEmail(message: EmailMessage): Promise<void> {
    console.info(`[EMAIL:DEV] to=${message.to} subject="${message.subject}"`);
  }
}

export const notificationAdapter: NotificationAdapter = new DevConsoleEmailAdapter();
