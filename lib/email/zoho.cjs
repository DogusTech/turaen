const { z } = require("zod")
const sender = "dogus.yilmaz@turaen.com"
function zohoMailer(env = process.env, createTransport = require("nodemailer").createTransport) {
  const host = env.ZOHO_SMTP_HOST?.trim(), port = env.ZOHO_SMTP_PORT?.trim()
  const user = env.ZOHO_SMTP_USER?.trim(), pass = env.ZOHO_SMTP_PASS
  const address = (env.SENDER_EMAIL ?? sender).trim().toLowerCase()
  if (address !== sender) throw Error("SENDER_EMAIL must match the approved campaign sender.")
  if (!host || !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(host) || !["465", "587"].includes(port) || !z.string().email().safeParse(user).success || !pass)
    throw Error("Configure Zoho SMTP locally or in server environment settings.")
  const transport = createTransport({ host, port: Number(port), secure: port === "465", requireTLS: port === "587",
    dnsTimeout: 3000, connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 6000,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true }, auth: { user, pass }, logger: false, debug: false })
  return { transport, from: { name: "Doğuş Yılmaz", address } }
}
module.exports = { sender, zohoMailer }
