"use strict";


const nodemailer = require("nodemailer");

const SMTP_HOST = String(process.env.SMTP_HOST || "").trim();
const SMTP_PORT = Number(process.env.SMTP_PORT) || 587;
const SMTP_SECURE = String(process.env.SMTP_SECURE || "").toLowerCase() === "true";
const SMTP_USER = String(process.env.SMTP_USER || "").trim();
const SMTP_PASSWORD = String(process.env.SMTP_PASSWORD || "").trim();
const SMTP_FROM = String(process.env.SMTP_FROM || SMTP_USER || "").trim();


const ORDER_NOTIFY_EMAILS = String(process.env.ORDER_NOTIFY_EMAIL || "")
  .split(",")
  .map(email => email.trim())
  .filter(Boolean);

function isEmailConfigured() {
  return Boolean(
    SMTP_HOST &&
    SMTP_USER &&
    SMTP_PASSWORD &&
    ORDER_NOTIFY_EMAILS.length > 0
  );
}


let transporter = null;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASSWORD
      }
    });
  }

  return transporter;
}


async function sendOrderEmail({ subject, html, text }) {
  if (!isEmailConfigured()) {
    throw new Error(
      "Email-уведомления не настроены " +
      "(проверь SMTP_HOST/SMTP_USER/SMTP_PASSWORD/ORDER_NOTIFY_EMAIL в .env)."
    );
  }

  const mailer = getTransporter();

  await mailer.sendMail({
    from: SMTP_FROM,
    to: ORDER_NOTIFY_EMAILS.join(", "),
    subject,
    html,
    text
  });
}

module.exports = {
  isEmailConfigured,
  sendOrderEmail
};
