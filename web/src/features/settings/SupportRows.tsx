// Settings › About and the Coach Pro page: the Support ID (RevenueCat's app user id, tap to copy)
// and "Lost access?". The web has no store restore: support finds the Paddle order and grants
// Coach Pro to the new browser's Support ID.
import { useState } from 'react'
import { t } from '../../i18n'
import { ISSUES_URL, SUPPORT_EMAIL } from '../../purchases/config'
import { usePurchases } from '../../purchases/store'
import { SettingsLink } from './SettingsRows'

export function SupportIdRow() {
  const { appUserId } = usePurchases()
  const [copied, setCopied] = useState(false)
  if (!appUserId) return null
  const copy = () => {
    void navigator.clipboard?.writeText(appUserId).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return <SettingsLink title={t('Support ID')} value={copied ? t('Copied') : appUserId.slice(-8)} kind="action" onClick={copy} testId="support-id" />
}

/** The support address with the Support ID filled in, else the iOS app's contact (GitHub issues). */
export function lostAccessHref(appUserId: string): string {
  if (!SUPPORT_EMAIL) return ISSUES_URL
  const subject = 'Chess Coach: lost access to Coach Pro'
  const body = `Support ID: ${appUserId}\nPaddle order number or receipt email: \n`
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function LostAccessRow() {
  const { appUserId } = usePurchases()
  return <SettingsLink title={t('Lost access?')} value={SUPPORT_EMAIL ? t('Email support') : t('Contact support')} kind="external" href={lostAccessHref(appUserId)} testId="lost-access" />
}
