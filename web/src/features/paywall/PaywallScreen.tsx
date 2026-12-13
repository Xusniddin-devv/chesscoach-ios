// Placeholder for the Coach Pro paywall (App/Features/Paywall/PaywallView.swift) until web
// purchases exist: the title, the moment's line, and Continue. After onboarding it continues to
// Home; opened for a feature (`?feature=`) it goes back where it came from.
import { useNavigate, useSearchParams } from 'react-router'
import { t } from '../../i18n'
import { useLanguage } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import s from '../onboarding/Onboarding.module.css'

export function PaywallScreen() {
  useLanguage()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const fromOnboarding = params.get('from') === 'onboarding'
  const proceed = () => {
    if (fromOnboarding || window.history.length <= 1) navigate('/', { replace: true })
    else navigate(-1)
  }
  return (
    <div className={`${s.screen} ${s.paywall}`} data-testid="paywall">
      <h1>{t('Coach Pro')}</h1>
      <p>{fromOnboarding ? t('Your plan is ready.') : t('Get the whole coach.')}</p>
      <ChunkyButton onClick={proceed} testId="paywall-continue">
        {t('Continue')}
      </ChunkyButton>
    </div>
  )
}
