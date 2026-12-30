// Port of App/Features/Settings/BoardLookPicker.swift: a row of board styles, a row of character
// sets and a row of piece sets, each tile drawn with the real art (the character switch stands
// in for the piece set while on).
import type { ReactNode } from 'react'
import {
  BOARD_THEMES,
  CHARACTER_SETS,
  characterSetTitle,
  PIECE_SETS,
  pieceAsset,
  pieceSetTitle,
  themeColors,
  themeTitle,
  type BoardTheme,
  type PieceCharacters,
  type PieceSet,
} from '../../ui/board/BoardLook'
import { usePref, writePref } from '../../data/prefsStore'
import { t } from '../../i18n'
import s from './Settings.module.css'

const SWATCH_PIECES = ['bn', 'bp', 'wp', 'wn']

/** A 2 × 2 corner of a board in `theme` with a knight and a pawn of each colour. */
function BoardSwatch({ theme, set, characters }: { theme: BoardTheme; set: PieceSet; characters?: PieceCharacters }) {
  const colors = themeColors(theme)
  return (
    <span className={s.swatch} style={colors.texture ? { backgroundImage: `url(${colors.texture})`, backgroundSize: '400% 400%' } : undefined} aria-hidden>
      {SWATCH_PIECES.map((code, i) => {
        const light = (i % 2 + Math.floor(i / 2)) % 2 === 0
        return (
          <span key={code} style={colors.texture ? undefined : { background: light ? colors.light : colors.dark }}>
            <img src={pieceAsset(code, set, characters)} alt="" />
          </span>
        )
      })}
    </span>
  )
}

function Choice({ title, selected, onClick, children, testId }: { title: string; selected: boolean; onClick: () => void; children: ReactNode; testId: string }) {
  return (
    <button type="button" className={`${s.choice} ${selected ? s.choiceOn : ''}`} onClick={onClick} aria-label={title} aria-pressed={selected} data-testid={testId}>
      <span className={s.choiceTile}>{children}</span>
      <span className={s.choiceTitle}>{title}</span>
    </button>
  )
}

export function BoardLookPicker() {
  const theme = usePref('pref.boardTheme')
  const set = usePref('pref.pieceSet')
  const characterSwitch = usePref('pref.characterPieces')
  const characterStyle = usePref('pref.characterSet')
  const characters = characterSwitch ? characterStyle : undefined
  return (
    <div className={s.picker} data-testid="board-look">
      <div className={s.pickerRow}>
        <span>{t('Board')}</span>
        <div className={s.choices}>
          {BOARD_THEMES.map((o) => (
            <Choice key={o} title={themeTitle(o)} selected={o === theme} onClick={() => void writePref('pref.boardTheme', o)} testId={`theme-${o}`}>
              <BoardSwatch theme={o} set={set} characters={characters} />
            </Choice>
          ))}
        </div>
      </div>
      <div className={s.pickerRow}>
        <span>{t('Characters')}</span>
        <div className={s.choices}>
          {CHARACTER_SETS.map((o) => (
            <Choice
              key={o}
              title={characterSetTitle(o)}
              selected={characters === o}
              onClick={() => {
                void writePref('pref.characterSet', o)
                void writePref('pref.characterPieces', true)
              }}
              testId={`characters-${o}`}
            >
              <BoardSwatch theme={theme} set={set} characters={o} />
            </Choice>
          ))}
        </div>
      </div>
      <div className={s.pickerRow}>
        <span>{t('Pieces')}</span>
        <div className={s.choices}>
          {PIECE_SETS.map((o) => (
            <Choice
              key={o}
              title={pieceSetTitle(o)}
              selected={characters === undefined && o === set}
              onClick={() => {
                void writePref('pref.pieceSet', o)
                void writePref('pref.characterPieces', false)
              }}
              testId={`pieces-${o}`}
            >
              <BoardSwatch theme={theme} set={o} />
            </Choice>
          ))}
        </div>
      </div>
    </div>
  )
}
