// Port of App/Features/Paywall/PaywallView.swift (`PaywallScreen`, `PlanTile`) for the web's one
// plan, Coach Pro Lifetime from Paddle. The three iOS tiles become one featured tile with the
// coach standing on it, the launch price's crossed-out regular price and its deadline
// (`LaunchOffer`). The price text is RevenueCat's. At most ~25 words besides the footer links.
//
// Moments (`?from=`): `onboarding` (last onboarding step), `launch` (the hard-paywall gate) and a
// Pro feature (`?feature=`, the in-app sheet with a close button). When the store can't sell
// (no prices, checkout refused) a blocking paywall offers the free tier instead: never a dead end.
// With sign-in configured, Buy first asks for an account (Google or Apple) so the purchase
// belongs to it, then goes on to the checkout.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { accounts, useAccount } from '../../auth/account'
import { authEnabled } from '../../auth/config'
import { SignInStep } from '../../auth/SignInButtons'
import { getLanguage, t } from '../../i18n'
import { APP_STORE_URL, LEGAL } from '../../purchases/config'
import { formatMicros, launchEndLabel, percentOff, regularLifetimeMicros } from '../../purchases/LaunchOffer'
import { canFallBack, paywallClosable, type PaywallMoment } from '../../purchases/LaunchRoute'
import { usePurchases } from '../../purchases/store'
import { CoachAvatar } from '../../ui/Coach'
import { Icon } from '../../ui/components'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import { Confetti } from '../play/Confetti'
import { BoardEdge } from '../onboarding/OnboardingParts'
import { ProShowcase } from './ProShowcase'
import s from './Paywall.module.css'
import d from './PaywallDesk.module.css'

function momentFrom(params: URLSearchParams): PaywallMoment {
  const from = params.get('from')
  if (from === 'onboarding') return 'onboarding'
  if (from === 'launch') return 'returning'
  return 'feature'
}

export function headlineFor(moment: PaywallMoment): string {
  switch (moment) {
    case 'onboarding':
      return t('Your plan is ready.')
    case 'returning':
      return t('Your plan is waiting.')
    case 'feature':
      return t('Get the whole coach.')
  }
}

/** `modal`: the desktop in-app variant, over the screen it was opened from. */
export function PaywallScreen({ modal = false }: { modal?: boolean }) {
  useLanguage()
  const desktop = useIsDesktop()
  const store = usePurchases()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const moment = momentFrom(params)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string>()
  const [checkoutFailed, setCheckoutFailed] = useState(false)
  const [celebrate, setCelebrate] = useState(false)
  const account = useAccount().account
  const [signInStep, setSignInStep] = useState(false)

  useEffect(() => {
    if (store.configured && (store.offer === 'idle' || store.offer === 'failed')) void store.loadOffer()
    // Once, on open: a retry is the user's call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const lang = getLanguage()
  const price = store.price
  const regular = price ? regularLifetimeMicros(price.amountMicros, price.currency) : undefined
  const percent = price && regular ? percentOff(price.amountMicros, regular) : undefined
  const pro = store.isPro
  const ready = !pro && store.offer === 'ready' && price !== undefined
  const storeFailed = !pro && (store.offer === 'failed' || store.offer === 'unavailable' || checkoutFailed)
  const closable = paywallClosable(moment, store.hardPaywall)
  const fallBack = canFallBack({ moment, configured: store.hardPaywall, storeFailed })

  const leave = () => {
    if (moment !== 'feature' || window.history.length <= 1) navigate('/', { replace: true })
    else navigate(-1)
  }

  // The desktop modal closes on Escape too.
  useEffect(() => {
    if (!modal || !closable) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && leave()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const continueFree = () => {
    store.fallBackToFree()
    navigate('/', { replace: true })
  }

  const buy = async () => {
    if (busy) return
    if (authEnabled() && !accounts.account) {
      setSignInStep(true)
      return
    }
    setBusy(true)
    setNote(undefined)
    const result = await store.buy(lang)
    setBusy(false)
    switch (result.kind) {
      case 'purchased':
        setCelebrate(true)
        break
      case 'cancelled':
        break
      case 'failed':
        setCheckoutFailed(true)
        setNote(result.reason === 'network' ? t("Couldn't reach the checkout. Check your connection and try again.") : t("Checkout isn't available right now."))
        break
    }
  }

  // Signed in from the step: on to the checkout, unless the account already has Pro.
  const buyRef = useRef(buy)
  buyRef.current = buy
  useEffect(() => {
    if (!signInStep || !account) return
    setSignInStep(false)
    if (!store.isPro) void buyRef.current()
  }, [signInStep, account, store.isPro])
  const askSignIn = signInStep && !pro && !account

  const buyButton = pro ? (
    <ChunkyButton onClick={leave} testId="paywall-done">
      {t('Done')}
    </ChunkyButton>
  ) : (
    <ChunkyButton onClick={() => void buy()} disabled={!ready || busy} testId="paywall-buy" style={ready ? undefined : { opacity: 0.4 }}>
      {busy ? t('One moment…') : t('Buy once')}
    </ChunkyButton>
  )
  const legal = (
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
  )

  if (desktop) {
    const panel = (
      <div className={`${d.split} ${modal ? d.inModal : ''}`} data-testid="paywall" data-moment={moment} role={modal ? 'dialog' : undefined} aria-modal={modal || undefined} onClick={(e) => e.stopPropagation()}>
        <section className={d.left}>
          <ProShowcase board={modal ? 320 : 440} />
        </section>
        <section className={d.right}>
          {closable && (
            <button type="button" className={`${s.close} ${d.close}`} onClick={leave} aria-label={t('Close')} data-testid="paywall-close">
              <Icon name="close" size={20} />
            </button>
          )}
          <h1 className={d.headline}>
            <span>{pro ? t('You have Coach Pro.') : headlineFor(moment)}</span>
            {!pro && percent !== undefined && <span className={s.accent}>{t('Lifetime %lld%% off.', percent)}</span>}
          </h1>
          {pro ? (
            <Unlocked celebrate={celebrate} redeemUrl={store.redeemUrl} />
          ) : ready ? (
            <div className={d.offer}>
              <div className={`${s.tileWrap} ${d.tileWrap}`}>
                <CoachAvatar pose="pleased" size={150} className={s.tileCoach} />
                <div className={s.tile} data-testid="paywall-tile">
                  <span className={s.tileName}>{t('Lifetime')}</span>
                  {regular !== undefined && <span className={s.deadline}>{t('until %@', launchEndLabel(lang))}</span>}
                  <span className={s.tileGap} />
                  {regular !== undefined && <del className={s.was}>{formatMicros(regular, price.currency, lang)}</del>}
                  <span className={s.price} data-testid="paywall-price">
                    {price.formatted}
                  </span>
                  <span className={s.unit}>{t('once')}</span>
                </div>
              </div>
              {note && (
                <p className={d.note} data-testid="paywall-note">
                  {note}
                </p>
              )}
            </div>
          ) : (
            <Status loading={store.offer === 'loading' || store.offer === 'idle'} canRetry={store.configured} onRetry={() => void store.loadOffer()} />
          )}
          <div className={d.actions}>
            {askSignIn ? <SignInStep align="start" /> : buyButton}
            {fallBack && (
              <button type="button" className={`${s.freeLink} ${d.freeLink}`} onClick={continueFree} data-testid="paywall-free">
                {t('Continue with the free version')}
              </button>
            )}
            <div className={d.links}>{legal}</div>
          </div>
        </section>
      </div>
    )
    if (modal) {
      return (
        <div className={d.layer} onClick={closable ? leave : undefined}>
          {panel}
        </div>
      )
    }
    return <div className={d.page}>{panel}</div>
  }

  return (
    <div className={s.screen} data-testid="paywall" data-moment={moment}>
      <div className={s.topBar}>
        {closable && (
          <button type="button" className={s.close} onClick={leave} aria-label={t('Close')} data-testid="paywall-close">
            <Icon name="close" size={20} />
          </button>
        )}
      </div>

      <div className={s.scroll}>
        <div className={s.body}>
          <div className={s.spacer} />
          <h1 className={s.headline}>
            <span>{pro ? t('You have Coach Pro.') : headlineFor(moment)}</span>
            {!pro && percent !== undefined && <span className={s.accent}>{t('Lifetime %lld%% off.', percent)}</span>}
          </h1>
          <div className={s.spacerLarge} />
          {pro ? (
            <Unlocked celebrate={celebrate} redeemUrl={store.redeemUrl} />
          ) : ready ? (
            <div className={s.offer}>
              <div className={s.tileWrap}>
                <CoachAvatar pose="pleased" size={150} className={s.tileCoach} />
                <div className={s.tile} data-testid="paywall-tile">
                  <span className={s.tileName}>{t('Lifetime')}</span>
                  {regular !== undefined && <span className={s.deadline}>{t('until %@', launchEndLabel(lang))}</span>}
                  <span className={s.tileGap} />
                  {regular !== undefined && <del className={s.was}>{formatMicros(regular, price.currency, lang)}</del>}
                  <span className={s.price} data-testid="paywall-price">
                    {price.formatted}
                  </span>
                  <span className={s.unit}>{t('once')}</span>
                </div>
              </div>
              <p className={s.detail} data-testid="paywall-note">
                {note ?? t('Pay once.\nCoach Pro is yours for good.').replace('\n', ' ')}
              </p>
            </div>
          ) : (
            <Status loading={store.offer === 'loading' || store.offer === 'idle'} canRetry={store.configured} onRetry={() => void store.loadOffer()} />
          )}
          <div className={s.spacer} />
        </div>
      </div>

      <div className={s.actions}>
        {askSignIn ? <SignInStep /> : buyButton}
        {fallBack && (
          <button type="button" className={s.freeLink} onClick={continueFree} data-testid="paywall-free">
            {t('Continue with the free version')}
          </button>
        )}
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

/** No prices yet, or none to be had: the coach on the board's edge and one calm line. */
function Status({ loading, canRetry, onRetry }: { loading: boolean; canRetry: boolean; onRetry: () => void }) {
  return (
    <div className={s.status} data-testid={loading ? 'paywall-loading' : 'paywall-error'}>
      <div className={s.statusStage}>
        <CoachAvatar pose="thinking" size={140} className={s.statusCoach} />
        <BoardEdge ranks={3} height={90} />
      </div>
      <p className={s.statusLine}>
        {loading ? (
          t('Loading prices…')
        ) : (
          <>
            <span>{t("Couldn't load prices.")}</span>
            {canRetry && (
              <button type="button" className={s.retry} onClick={onRetry} data-testid="paywall-retry">
                {t('Try again')}
              </button>
            )}
          </>
        )}
      </p>
    </div>
  )
}

/** After the purchase: the coach, "Everything is unlocked." and, when RevenueCat made one, the iPhone link. */
function Unlocked({ celebrate, redeemUrl }: { celebrate: boolean; redeemUrl?: string }) {
  return (
    <div className={s.unlocked} data-testid="paywall-unlocked">
      {celebrate && (
        <div className={s.confetti}>
          <Confetti />
        </div>
      )}
      <CoachAvatar pose="pleased" size={160} />
      <p className={s.statusLine}>{t('Everything is unlocked.')}</p>
      {redeemUrl && <IPhoneUnlock redeemUrl={redeemUrl} />}
    </div>
  )
}

/** RevenueCat's redemption link opens the iOS app (scheme `rc-ac54c07f96`) and moves Pro there. */
export function IPhoneUnlock({ redeemUrl, wide = false }: { redeemUrl: string; wide?: boolean }) {
  return (
    <div className={`${s.iphone} ${wide ? s.wide : ''}`} data-testid="iphone-unlock">
      <a className={s.iphoneButton} href={redeemUrl}>
        {t('Also unlock on iPhone')}
      </a>
      <p className={s.iphoneHint}>
        {t('Open this on your iPhone with Chess Coach installed.')}{' '}
        <a href={APP_STORE_URL} target="_blank" rel="noopener">
          {t('Get the iPhone app')}
        </a>
      </p>
    </div>
  )
}
