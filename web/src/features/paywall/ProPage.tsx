// Port of App/Features/Paywall/ProPage.swift + Membership.swift for the web's lifetime case:
// Settings › Coach Pro for a user who has it. The plan card with the coach, the iPhone
// redemption link when RevenueCat made one, the Support ID, and Terms · Privacy · Refunds.
// No Manage subscription and no Restore: the web sells one payment, and a lost browser is
// restored by support from the Support ID.
import { getLanguage, t } from '../../i18n'
import { LEGAL } from '../../purchases/config'
import { usePurchases } from '../../purchases/store'
import type { Membership } from '../../purchases/types'
import { CoachAvatar } from '../../ui/Coach'
import { useLanguage } from '../../ui/observable'
import p from '../../ui/page.module.css'
import { NavHeader, SettingsGroup } from '../settings/SettingsRows'
import { LostAccessRow, SupportIdRow } from '../settings/SupportRows'
import s from './ProPage.module.css'
import { IPhoneUnlock } from './PaywallScreen'

/** A gift ending later than this has no date worth showing (promo grants run to 2100). */
const NO_REAL_END_MS = 50 * 365 * 24 * 3600 * 1000

/** iOS `MembershipCopy` for lifetime and gift. */
export function membershipCopy(m: Membership | undefined, now = Date.now(), locale = 'en'): { title: string; price: string; status: string } {
  if (!m) return { title: t('Coach Pro'), price: '', status: t('Active') }
  if (m.kind === 'lifetime') return { title: t('Coach Pro Lifetime'), price: t('Paid once'), status: t('Yours for good') }
  const endless = m.expires === undefined || m.expires - now > NO_REAL_END_MS
  const date = m.expires === undefined ? '' : new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(m.expires))
  return { title: t('Coach Pro'), price: t('A gift'), status: endless ? t('No end date') : t('Until %@', date) }
}

export function ProPage() {
  useLanguage()
  const store = usePurchases()
  const copy = membershipCopy(store.membership, Date.now(), getLanguage())
  return (
    <div className={p.page} data-testid="pro-page">
      <NavHeader title={t('Coach Pro')} back="/you/settings" />
      <div className={s.groups}>
        <SettingsGroup title={t('Your plan')}>
          <div className={s.plan}>
            <div className={s.facts}>
              <span className={s.title}>{copy.title}</span>
              {copy.price && <span className={s.line}>{copy.price}</span>}
              <span className={s.line}>{copy.status}</span>
            </div>
            <CoachAvatar pose="pleased" size={88} className={s.coach} />
          </div>
        </SettingsGroup>

        {store.redeemUrl && <IPhoneUnlock redeemUrl={store.redeemUrl} wide />}

        <SettingsGroup footer={t('Support uses your Support ID to restore Coach Pro in a new browser.')}>
          <SupportIdRow />
          <LostAccessRow />
        </SettingsGroup>

        <nav className={s.links}>
          <a href={LEGAL.terms} target="_blank" rel="noopener">
            {t('Terms')}
          </a>
          <a href={LEGAL.privacy} target="_blank" rel="noopener">
            {t('Privacy')}
          </a>
          <a href={LEGAL.refunds} target="_blank" rel="noopener">
            {t('Refunds')}
          </a>
        </nav>
      </div>
    </div>
  )
}
