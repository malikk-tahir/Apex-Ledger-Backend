import nodemailer from 'nodemailer';

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
}

// Sends an email through Gmail using SMTP_MAIL and SMTP_PASSWORD (a Google app password)
const sendEmail = async ({ to, subject, html }: EmailOptions): Promise<void> => {
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.SMTP_MAIL,
      pass: process.env.SMTP_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: `Apex Ledger <${process.env.SMTP_MAIL}>`,
    to,
    subject,
    html,
  });
};

export default sendEmail;
