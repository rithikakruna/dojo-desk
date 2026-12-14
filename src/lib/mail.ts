// Outgoing email. Set SMTP_URL (e.g. smtps://user%40gmail.com:app-password@smtp.gmail.com:465) to send real email.
// Without it the message is printed in the terminal window that runs the app, so a reset still works on this computer.

export const mailReady = () => !!process.env.SMTP_URL;

export async function sendMail(to: string, subject: string, text: string) {
  const url = process.env.SMTP_URL;
  if (!url) {
    console.log(`\n[DOJO DESK] Email is not set up (SMTP_URL), so it is shown here instead.\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`);
    return;
  }
  const nodemailer = await import("nodemailer");
  const from = process.env.MAIL_FROM || decodeURIComponent(new URL(url).username);
  await nodemailer.createTransport(url).sendMail({ from, to, subject, text });
}
