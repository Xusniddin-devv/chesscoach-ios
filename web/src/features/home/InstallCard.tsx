// Home's one-time install card: "Install" replays Chrome's prompt; on iPhone and iPad it points
// to the App Store app instead. "Not now" hides it for good (Settings › About keeps the action).
import { dismissInstallCard, installCardDismissed, promptInstall, useInstallOffer } from '../../app/install'
import { t } from '../../i18n'
import { APP_STORE_URL } from '../../purchases/config'
import s from './InstallCard.module.css'

export function InstallCard() {
  const offer = useInstallOffer()
  if (offer === 'none' || installCardDismissed()) return null
  const iphone = offer === 'appStore'
  return (
    <section className={s.card} data-testid="install-card">
      <img src="/assets/app/icon-192.png" alt="" width={48} height={48} className={s.icon} />
      <div className={s.text}>
        <strong>{iphone ? t('Chess Coach for iPhone') : t('Install Chess Coach')}</strong>
        <span>{iphone ? t('The iPhone app is on the App Store.') : t('Opens like an app and works offline.')}</span>
        <div className={s.actions}>
          {iphone ? (
            <a className={s.primary} href={APP_STORE_URL} target="_blank" rel="noopener" data-testid="install-appstore">
              {t('Get the iPhone app')}
            </a>
          ) : (
            <button type="button" className={s.primary} onClick={() => void promptInstall()} data-testid="install-prompt">
              {t('Install')}
            </button>
          )}
          <button type="button" className={s.quiet} onClick={dismissInstallCard} data-testid="install-dismiss">
            {t('Not now')}
          </button>
        </div>
      </div>
    </section>
  )
}
