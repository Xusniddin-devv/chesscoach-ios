// Port of App/Features/Play/BotPickerView.swift: the bots as a sparring ladder (beat a bot to open
// the next), then mode and colour, and a pinned Play button.
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Bot } from '../../core/play/Bots'
import { BotLadder, type Rung } from '../../core/play/BotLadder'
import { PlayerProfile } from '../../core/play/PlayerProfile'
import type { PlayMode } from '../../core/persistence/GameSnapshot'
import { usePlayerContext } from '../../data/player'
import { readPref } from '../../data/prefsStore'
import { t } from '../../i18n'
import { AvatarImage, Icon, PrimaryButton, SectionLabel, Segmented, botAvatar } from '../../ui/components'
import { integer } from '../../ui/format'
import { NavHeader } from '../../ui/NavHeader'
import { DeskCard, DeskPage } from '../../ui/desk/Desk'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import type { ColorChoice, PlaySetup } from './PlaySetup'
import s from './BotPicker.module.css'

/** The bot closest in strength to the player (800 → Rookie Ron until ratings exist). */
function suggested(): Bot {
  return [...Bot.all].sort((a, b) => Math.abs(a.elo - PlayerProfile.defaultRating) - Math.abs(b.elo - PlayerProfile.defaultRating))[0]
}

export function BotPicker() {
  useLanguage()
  const navigate = useNavigate()
  const player = usePlayerContext()
  const [selected, setSelected] = useState<Bot>()
  const [mode, setMode] = useState<PlayMode>(() => readPref('pref.defaultMode'))
  const [color, setColor] = useState<ColorChoice>('white')
  const desktop = useIsDesktop()

  const ladder = new BotLadder(player?.wins ?? {}, player?.rating)
  const bot = selected ?? ladder.next ?? suggested()

  const start = () => {
    const setup: PlaySetup = { botId: bot.id, mode, color }
    navigate('/play/game', { state: setup })
  }

  const rows =
    player &&
    ladder.bots.map((b, i) => (
      <LadderRow
        key={b.id}
        bot={b}
        rung={ladder.rungs[i]}
        selected={b.id === bot.id}
        first={i === 0}
        last={i === ladder.bots.length - 1}
        railAboveDone={i > 0 && ladder.rungs[i - 1].kind === 'beaten'}
        railBelowDone={ladder.rungs[i].kind === 'beaten'}
        onSelect={() => ladder.isOpen(b) && setSelected(b)}
      />
    ))
  const modeControl = (
    <Segmented
      label={t('Mode')}
      value={mode}
      onChange={setMode}
      options={[
        { value: 'training', title: t('Training') },
        { value: 'silent', title: t('Silent') },
      ]}
    />
  )
  const colorControl = (
    <Segmented
      label={t('Play as')}
      value={color}
      onChange={setColor}
      options={[
        { value: 'white', title: t('White') },
        { value: 'black', title: t('Black') },
        { value: 'random', title: t('Random') },
      ]}
    />
  )

  if (desktop) {
    return (
      <DeskPage
        title={t('Sparring')}
        testId="bot-picker"
        rail={
          <DeskCard testId="bot-card">
            <div className={s.deskBot}>
              <AvatarImage src={botAvatar(bot)} size={96} />
              <span className={s.deskBotText}>
                <span className={s.deskBotName}>{bot.name}</span>
                <span className={s.elo}>{integer(bot.elo)}</span>
              </span>
            </div>
            <p className={s.deskBlurb}>{bot.blurb}</p>
            <div className={s.deskSetting}>
              <SectionLabel className={s.settingLabel}>{t('Mode')}</SectionLabel>
              {modeControl}
              <p className={s.explanation}>{mode === 'training' ? t('The coach stops you after a mistake.') : t('No interruptions. Moves are still graded.')}</p>
            </div>
            <div className={s.deskSetting}>
              <SectionLabel className={s.settingLabel}>{t('Play as')}</SectionLabel>
              {colorControl}
            </div>
            <PrimaryButton title={t('Play %@', bot.name)} onClick={start} testId="play-bot" />
          </DeskCard>
        }
      >
        <div className={`${s.ladder} ${s.deskLadder}`} role="list">
          {rows}
        </div>
      </DeskPage>
    )
  }

  return (
    <div className={s.page}>
      <NavHeader largeTitle={t('Sparring')} />
      <div className={s.ladder} role="list">
        {player &&
          ladder.bots.map((b, i) => (
            <LadderRow
              key={b.id}
              bot={b}
              rung={ladder.rungs[i]}
              selected={b.id === bot.id}
              first={i === 0}
              last={i === ladder.bots.length - 1}
              railAboveDone={i > 0 && ladder.rungs[i - 1].kind === 'beaten'}
              railBelowDone={ladder.rungs[i].kind === 'beaten'}
              onSelect={() => ladder.isOpen(b) && setSelected(b)}
            />
          ))}
      </div>
      <div className={s.setup}>
        <div className={s.settingRow}>
          <SectionLabel className={s.settingLabel}>{t('Mode')}</SectionLabel>
          <Segmented
            label={t('Mode')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'training', title: t('Training') },
              { value: 'silent', title: t('Silent') },
            ]}
          />
        </div>
        <p className={s.explanation}>
          {mode === 'training' ? t('The coach stops you after a mistake.') : t('No interruptions. Moves are still graded.')}
        </p>
        <div className={s.settingRow}>
          <SectionLabel className={s.settingLabel}>{t('Play as')}</SectionLabel>
          <Segmented
            label={t('Play as')}
            value={color}
            onChange={setColor}
            options={[
              { value: 'white', title: t('White') },
              { value: 'black', title: t('Black') },
              { value: 'random', title: t('Random') },
            ]}
          />
        </div>
        <PrimaryButton title={t('Play %@', bot.name)} onClick={start} className={s.play} testId="play-bot" />
      </div>
    </div>
  )
}

function LadderRow({
  bot,
  rung,
  selected,
  first,
  last,
  railAboveDone,
  railBelowDone,
  onSelect,
}: {
  bot: Bot
  rung: Rung
  selected: boolean
  first: boolean
  last: boolean
  railAboveDone: boolean
  railBelowDone: boolean
  onSelect: () => void
}) {
  const locked = rung.kind === 'locked'
  return (
    <button
      type="button"
      role="listitem"
      className={`${s.row} ${selected ? s.rowSelected : ''}`}
      aria-pressed={selected}
      aria-disabled={locked}
      onClick={onSelect}
      data-testid={`bot-${bot.id}`}
    >
      <span className={s.figure}>
        <span className={s.rail} style={{ top: -14, bottom: '50%', background: first ? 'transparent' : railAboveDone ? 'var(--color-text-secondary)' : 'var(--color-surface2)' }} />
        <span className={s.rail} style={{ top: '50%', bottom: -14, background: last ? 'transparent' : railBelowDone ? 'var(--color-text-secondary)' : 'var(--color-surface2)' }} />
        <AvatarImage src={botAvatar(bot)} size={52} className={locked ? s.locked : undefined} />
        {selected && <span className={s.ring} />}
      </span>
      <span className={s.text}>
        <span className={s.nameLine}>
          <span className={s.name} style={{ color: locked ? 'var(--color-text-secondary)' : undefined }}>
            {bot.name}
          </span>
          <span className={s.elo}>{integer(bot.elo)}</span>
        </span>
        <RungStatus bot={bot} rung={rung} />
      </span>
    </button>
  )
}

function RungStatus({ bot, rung }: { bot: Bot; rung: Rung }) {
  switch (rung.kind) {
    case 'beaten':
      return <span className={s.status}>{rung.wins === 1 ? t('Beaten · 1 win') : t('Beaten · %lld wins', rung.wins)}</span>
    case 'next':
      return <span className={`${s.status} ${s.next}`}>{t('Next up')}</span>
    case 'open':
      return <span className={`${s.status} ${s.blurb}`}>{bot.blurb}</span>
    case 'locked':
      return (
        <span className={s.status}>
          <Icon name="lock" size={13} />
          {t('Beat %@ to unlock', rung.requires.name)}
        </span>
      )
  }
}
