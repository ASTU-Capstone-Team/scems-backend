export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Abstraction for outbound notifications (Email in MVP; SMS-ready for future enablement).
 */
export interface NotificationAdapter {
  sendEmail(message: EmailMessage): Promise<void>;
}
