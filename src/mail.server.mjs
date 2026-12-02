import { createMailSender } from './modules/mail/index.mjs'

// Construct only on send. Local capture, when enabled, never uses a provider.
export function operatorMail(env) {
 if (env.MAIL_PROVIDER === 'none') return undefined
 if (env.RER_DEMO === '1' || (env.MAIL_PROVIDER === 'development' && env.AUTH_LOCAL === 'true')) {
  const sender = createMailSender({ provider: 'development', mode: 'development' })
  const outbox = env.developmentMailOutbox
  if (!outbox) return sender
  return {
   async send(message) {
    const result = await sender.send(message)
    await outbox.put(message)
    return result
   },
  }
 }
 if (!env.MAIL_PROVIDER || env.MAIL_PROVIDER === 'development') return undefined
 return {
  send(message) {
   return createMailSender({ provider: env.MAIL_PROVIDER, mode: 'production', apiKey: env.MAIL_API_KEY,
    ...(env.MAIL_PROVIDER === 'rer' ? { relayUrl: env.MAIL_RELAY_URL } : {}),
    ...(env.MAIL_PROVIDER === 'cloudflare' ? { accountId: env.MAIL_ACCOUNT_ID } : {}),
   }).send(message)
  },
 }
}
