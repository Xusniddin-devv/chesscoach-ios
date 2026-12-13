// Port of App/Features/Settings/SettingsView.swift: your games (linked account, change, unlink),
// play defaults, the board look, feedback, Coach Pro, about (language, licenses, source,
// version, support ID) and reset. Pushed from the You tab's gear.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import pkg from '../../../package.json'
import { APP_STORE_URL, LEGAL } from '../../purchases/config'
import { promptInstall, useInstallOffer } from '../../app/install'
import { backgroundAnalysis } from '../../data/backgroundAnalysis'
import { getProfile, resetAll, saveProfile, type BoardWording, type ProfileRow } from '../../data/db'
import { usePref, writePref } from '../../data/prefsStore'
import { useIsPro } from '../../data/player'
import { notifyDataChanged } from '../../data/training'
import { getLanguage, LANGUAGE_NAMES, LANGUAGES, setLanguage, t, type Language } from '../../i18n'
import { Icon, Segmented } from '../../ui/components'
import { useLanguage } from '../../ui/observable'
import { useUpgrade } from '../../ui/ProGate'
import { BoardLookPicker } from './BoardLookPicker'
import { NavHeader, SettingsGroup, SettingsLink, SettingsRow, SettingsToggle } from './SettingsRows'
import { LostAccessRow, SupportIdRow } from './SupportRows'
import p from '../../ui/page.module.css'
import s from './Settings.module.css'

export const SOURCE_URL = 'https://github.com/Xusniddin-devv/chesscoach-ios'
export const APP_VERSION: string = pkg.version

function platformTitle(platform: string): string {
  return platform === 'lichess' ? 'Lichess' : 'chess.com'
}

export function SettingsScreen() {
  useLanguage()
  const navigate = useNavigate()
  const isPro = useIsPro()
  const upgrade = useUpgrade()
  const sound = usePref('pref.sound')
  const haptics = usePref('pref.haptics')
  const coordinates = usePref('pref.boardCoordinates')
  const characters = usePref('pref.characterPieces')
  const defaultMode = usePref('pref.defaultMode')
  const explicitWording = usePref('pref.moveWording')
  const [profile, setProfile] = useState<ProfileRow>()
  const [confirm, setConfirm] = useState<'unlink' | 'reset'>()
  const [resetFailed, setResetFailed] = useState(false)
  const install = useInstallOffer()

  useEffect(() => {
    void getProfile().then(setProfile)
  }, [])

  const linked = profile && profile.platform !== '' && profile.username !== '' ? profile : undefined
  const wording: BoardWording = explicitWording ?? ((profile?.currentRating ?? 800) < 1200 ? 'words' : 'notation')

  const unlink = async () => {
    if (!profile) return
    const { id: _id, updated: _updated, ...rest } = profile
    await saveProfile({ ...rest, platform: '', username: '', avatarURL: undefined })
    setProfile(await getProfile())
    notifyDataChanged()
  }

  const reset = async () => {
    backgroundAnalysis.stopAll()
    try {
      await resetAll()
      setResetFailed(false)
      // Preferences live in memory too: start over from a clean load (onboarding).
      window.location.assign('/')
    } catch {
      setResetFailed(true)
    }
  }

  const importTitle = linked ? t('Change account') : t('Import games')
  const gamesFooter = linked ? t('Change account reads the latest 20 games of another chess.com or Lichess account.') : t('Reads your latest 20 chess.com or Lichess games and builds a new week of training.')

  return (
    <div className={p.page} data-testid="settings">
      <NavHeader title={t('Settings')} back="/you" />
      <div className={s.groups}>
        <SettingsGroup title={t('Your games')} footer={gamesFooter}>
          {linked && <SettingsRow title={t('Linked account')} detail={`${platformTitle(linked.platform)} · ${linked.username}`} />}
          {isPro ? (
            <SettingsLink title={importTitle} onClick={() => navigate('/onboarding?reimport=1')} testId="reimport" />
          ) : (
            <SettingsLink title={importTitle} value={t('Pro')} onClick={() => upgrade()} />
          )}
          {linked && <SettingsLink title={t('Unlink account')} kind="action" color="var(--color-text-secondary)" onClick={() => setConfirm('unlink')} testId="unlink" />}
        </SettingsGroup>

        <SettingsGroup title={t('Play')}>
          <SettingsRow title={t('Default mode')}>
            <div className={s.segment}>
              <Segmented
                label={t('Default mode')}
                value={defaultMode}
                options={[
                  { value: 'training', title: t('Training') },
                  { value: 'silent', title: t('Silent') },
                ]}
                onChange={(v) => void writePref('pref.defaultMode', v)}
              />
            </div>
          </SettingsRow>
          <SettingsRow title={t('Show moves as')}>
            <div className={s.segment}>
              <Segmented
                label={t('Show moves as')}
                value={wording}
                options={[
                  { value: 'words', title: t('Words') },
                  { value: 'notation', title: t('Notation') },
                ]}
                onChange={(v) => void writePref('pref.moveWording', v)}
              />
            </div>
          </SettingsRow>
        </SettingsGroup>

        <SettingsGroup title={t('Look')}>
          <BoardLookPicker />
          <SettingsToggle title={t('Character pieces')} on={characters} onChange={(v) => void writePref('pref.characterPieces', v)} />
          <SettingsToggle title={t('Board coordinates')} on={coordinates} onChange={(v) => void writePref('pref.boardCoordinates', v)} />
        </SettingsGroup>

        <SettingsGroup title={t('Feedback')}>
          <SettingsToggle title={t('Sounds')} on={sound} onChange={(v) => void writePref('pref.sound', v)} testId="sound" />
          <SettingsToggle title={t('Haptics')} on={haptics} onChange={(v) => void writePref('pref.haptics', v)} />
        </SettingsGroup>

        <SettingsGroup title={t('Coach Pro')}>
          {isPro ? (
            <SettingsLink title={t('Coach Pro')} value={t('Active')} onClick={() => navigate('/you/settings/pro')} testId="pro-row" />
          ) : (
            <SettingsLink title={t('Get Coach Pro')} color="var(--color-accent)" onClick={() => upgrade()} testId="get-pro" />
          )}
        </SettingsGroup>

        <SettingsGroup title={t('About')} footer={`${t('Support uses your Support ID to restore Coach Pro in a new browser.')} ${t('Chess Coach is free software (GPLv3). Powered by Stockfish.')}`}>
          <SettingsLink title={t('Language')} value={LANGUAGE_NAMES[getLanguage()]} onClick={() => navigate('/you/settings/language')} testId="language" />
          {install === 'prompt' && <SettingsLink title={t('Install app')} kind="action" color="var(--color-accent)" onClick={() => void promptInstall()} testId="install-app" />}
          {install === 'appStore' && <SettingsLink title={t('Get the iPhone app')} kind="external" href={APP_STORE_URL} testId="install-appstore" />}
          <SettingsLink title={t('Licenses')} onClick={() => navigate('/you/settings/licenses')} testId="licenses" />
          <SettingsLink title={t('Source code')} kind="external" href={SOURCE_URL} />
          <SettingsLink title={t('Terms')} kind="external" href={LEGAL.terms} testId="terms" />
          <SettingsLink title={t('Privacy')} kind="external" href={LEGAL.privacy} />
          <SettingsLink title={t('Refunds')} kind="external" href={LEGAL.refunds} />
          <SettingsRow title={t('Version')}>
            <span className={`${s.value} ${s.mono}`}>{APP_VERSION}</span>
          </SettingsRow>
          <SupportIdRow />
          <LostAccessRow />
        </SettingsGroup>

        <SettingsGroup footer={resetFailed ? t("Couldn't delete everything. Try again.") : undefined}>
          <SettingsLink title={t('Reset all data')} kind="action" color="var(--color-danger)" onClick={() => setConfirm('reset')} testId="reset" />
        </SettingsGroup>
      </div>

      {confirm === 'unlink' && linked && (
        <ConfirmSheet
          title={t('Unlink %@ on %@?', linked.username, platformTitle(linked.platform))}
          message={t('New games stop syncing. The games already here, and your rating, stay.')}
          action={t('Unlink')}
          onConfirm={() => {
            setConfirm(undefined)
            void unlink()
          }}
          onCancel={() => setConfirm(undefined)}
        />
      )}
      {confirm === 'reset' && (
        <ConfirmSheet
          title={t('Delete all games and settings?')}
          message={t('Your games, progress and settings on this device are removed.')}
          action={t('Delete everything')}
          onConfirm={() => {
            setConfirm(undefined)
            void reset()
          }}
          onCancel={() => setConfirm(undefined)}
        />
      )}
    </div>
  )
}

/** The iOS confirmation dialog: a sheet at the bottom (a centred card on desktop). */
function ConfirmSheet({ title, message, action, onConfirm, onCancel }: { title: string; message: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onCancel])
  return (
    <div className={s.scrim} onClick={onCancel}>
      <div className={s.sheet} role="alertdialog" aria-label={title} onClick={(e) => e.stopPropagation()} data-testid="confirm">
        <div className={s.sheetCard}>
          <div className={s.sheetHead}>
            <strong>{title}</strong>
            <span>{message}</span>
          </div>
          <button type="button" className={s.sheetDanger} onClick={onConfirm} data-testid="confirm-yes">
            {action}
          </button>
        </div>
        <button type="button" className={s.sheetCancel} onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </div>
  )
}

/** Settings › Language: the five languages, each named in itself. */
export function LanguageScreen() {
  useLanguage()
  const current = getLanguage()
  return (
    <div className={p.page} data-testid="language-screen">
      <NavHeader title={t('Language')} back="/you/settings" />
      <div className={s.groups}>
        <SettingsGroup>
          {LANGUAGES.map((lang: Language) => (
            <button key={lang} type="button" className={`${s.row} ${s.link}`} onClick={() => void setLanguage(lang)} aria-pressed={lang === current} data-testid={`lang-${lang}`}>
              <span className={s.rowText}>{LANGUAGE_NAMES[lang]}</span>
              {lang === current && <Icon name="check" size={18} className={s.check} />}
            </button>
          ))}
        </SettingsGroup>
      </div>
    </div>
  )
}
