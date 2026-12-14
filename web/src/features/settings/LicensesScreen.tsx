// Port of App/Features/Licenses/LicensesView.swift: the GPL notice with the source link, then
// third-party software, data and art; each opens its note, link and full text.
import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { t } from '../../i18n'
import { useLanguage } from '../../ui/observable'
import { SOURCE_URL } from './SettingsScreen'
import { NavHeader, SettingsGroup, SettingsLink } from './SettingsRows'
import p from '../../ui/page.module.css'
import s from './Settings.module.css'

interface Entry {
  id: string
  name: () => string
  license: string
  /** Text file under /licenses/. */
  file?: string
  note?: () => string
  url?: string
}

const SOFTWARE: Entry[] = [
  {
    id: 'stockfish',
    name: () => 'Stockfish 18',
    license: 'GPLv3',
    file: 'GPLv3.txt',
    note: () => t('The chess engine behind every grade, hint and bot. Copyright the Stockfish developers (see Authors).'),
    url: 'https://github.com/official-stockfish/Stockfish',
  },
  { id: 'stockfish-authors', name: () => t('Stockfish authors'), license: '', file: 'Stockfish-AUTHORS.txt', url: 'https://github.com/nmrugg/stockfish.js' },
  { id: 'chess-js', name: () => 'chess.js', license: 'BSD-2-Clause', file: 'chess.js-LICENSE.txt', url: 'https://github.com/jhlywa/chess.js' },
  { id: 'revenuecat', name: () => 'RevenueCat', license: 'MIT', file: 'purchases-ios-LICENSE.txt', url: 'https://github.com/RevenueCat' },
]

const DATA: Entry[] = [
  {
    id: 'lichess-openings',
    name: () => t('Lichess opening names'),
    license: 'CC0',
    note: () => t('Opening names from lichess-org/chess-openings, dedicated to the public domain (CC0 1.0).'),
    url: 'https://github.com/lichess-org/chess-openings',
  },
  {
    id: 'lichess-puzzles',
    name: () => t('Lichess puzzles'),
    license: 'CC0',
    note: () => t('Puzzles from the Lichess puzzle database, dedicated to the public domain (CC0 1.0).'),
    url: 'https://database.lichess.org/#puzzles',
  },
]

const ART: Entry[] = [
  {
    id: 'icons8',
    name: () => t('Icons by Icons8 (icons8.com)'),
    license: 'Icons8',
    note: () => t('Interface icons by Icons8 (icons8.com), used under the Icons8 licence with attribution.'),
    url: 'https://icons8.com',
  },
]

const ALL = [...SOFTWARE, ...DATA, ...ART]

export function LicensesScreen() {
  useLanguage()
  return (
    <div className={p.page} data-testid="licenses">
      <NavHeader title={t('Licenses')} back="/you/settings" />
      <div className={s.groups}>
        <LicensesList />
      </div>
    </div>
  )
}

/** The GPL notice, then every licence by group (Settings › Licenses; inline on desktop). */
export function LicensesList() {
  const navigate = useNavigate()
  const group = (title: string, entries: Entry[], withValue: boolean) => (
    <SettingsGroup title={title}>
      {entries.map((e) => (
        <SettingsLink key={e.id} title={e.name()} value={withValue && e.license ? e.license : undefined} onClick={() => navigate(`/you/settings/licenses/${e.id}`)} testId={`license-${e.id}`} />
      ))}
    </SettingsGroup>
  )
  return (
    <>
        <div className={s.notice}>
          <strong>{t('Powered by Stockfish')}</strong>
          <span>{t('Chess Coach is free software: you can redistribute and modify it under the terms of the GNU General Public License, version 3. It comes with no warranty. The complete source code is public.')}</span>
          <a href={SOURCE_URL} target="_blank" rel="noreferrer">
            {SOURCE_URL.replace('https://', '')}
          </a>
        </div>
        {group(t('Software'), SOFTWARE, true)}
        {group(t('Data'), DATA, true)}
        {group(t('Art'), ART, false)}
    </>
  )
}

/** One licence: its note and link, then the full text in mono. */
export function LicenseTextScreen() {
  useLanguage()
  const { id } = useParams()
  const entry = ALL.find((e) => e.id === id)
  const [text, setText] = useState<string>()
  useEffect(() => {
    if (!entry?.file) return
    let live = true
    void fetch(`/licenses/${entry.file}`)
      .then((r) => (r.ok ? r.text() : undefined))
      .then((body) => live && setText(body))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [entry])
  if (!entry) return <Navigate to="/you/settings/licenses" replace />
  return (
    <div className={p.page} data-testid="license-text">
      <NavHeader title={entry.name()} back="/you/settings/licenses" />
      <div className={s.licenseBody}>
        {entry.note && <p className={p.secondary}>{entry.note()}</p>}
        {entry.url && (
          <a className={s.licenseLink} href={entry.url} target="_blank" rel="noreferrer">
            {entry.url.replace('https://', '')}
          </a>
        )}
        {text && <pre className={s.licenseText}>{text}</pre>}
      </div>
    </div>
  )
}
