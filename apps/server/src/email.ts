// Transactional email through the Resend HTTP API (https://resend.com/docs/api-reference).
// Without RESEND_API_KEY nothing is sent and a warning is logged instead, so local
// development and environments without email keep working.

const RESEND_URL = 'https://api.resend.com/emails';

type Email = { to: string; subject: string; text: string; html: string };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

export const sendEmail = async ({ to, subject, text, html }: Email): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    console.warn(`Email not sent (RESEND_API_KEY or EMAIL_FROM missing): "${subject}"`);
    return;
  }

  const response = await fetch(RESEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, text, html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Resend responded ${response.status}: ${await response.text()}`);
  }
};

// Sends in the background: the caller answers at once, so response time does not
// reveal whether the address belongs to an account.
export const sendEmailInBackground = (email: Email) => {
  sendEmail(email).catch(error => console.error('Email sending failed:', error));
};

const layout = (title: string, body: string, buttonText: string, url: string) => `<!doctype html>
<html lang="uk"><body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
<tr><td>
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 24px">${body}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-size:15px">${escapeHtml(buttonText)}</a></p>
<p style="font-size:13px;line-height:1.5;color:#71717a;margin:0">Якщо кнопка не працює, відкрийте це посилання:<br><a href="${escapeHtml(url)}" style="color:#71717a;word-break:break-all">${escapeHtml(url)}</a></p>
<p style="font-size:13px;line-height:1.5;color:#71717a;margin:16px 0 0">Якщо ви цього не робили, просто проігноруйте лист.</p>
</td></tr></table>
<p style="text-align:center;font-size:12px;color:#a1a1aa;margin:16px 0 0">Utility Hub</p>
</body></html>`;

export const resetPasswordEmail = (to: string, url: string): Email => ({
  to,
  subject: 'Utility Hub: скидання пароля',
  text: `Щоб задати новий пароль, відкрийте посилання (діє 1 годину):\n${url}\n\nЯкщо ви цього не робили, просто проігноруйте лист.`,
  html: layout(
    'Скидання пароля',
    'Ми отримали запит на зміну пароля до вашого акаунта. Посилання діє 1 годину.',
    'Задати новий пароль',
    url,
  ),
});

export const verifyEmailEmail = (to: string, url: string): Email => ({
  to,
  subject: 'Utility Hub: підтвердіть email',
  text: `Щоб підтвердити адресу email, відкрийте посилання:\n${url}\n\nЯкщо ви цього не робили, просто проігноруйте лист.`,
  html: layout(
    'Підтвердіть email',
    'Дякуємо за реєстрацію в Utility Hub. Підтвердіть, що це ваша адреса.',
    'Підтвердити email',
    url,
  ),
});
