// "Share": renders the card and hands it to the share sheet, or saves it and copies the link.
// `chunky` for result screens, `round` for a header (Review).
import { useState } from 'react'
import { t } from '../../i18n'
import { Icon } from '../../ui/components'
import { RoundButton } from '../../ui/NavHeader'
import { CHUNKY_SURFACE, ChunkyButton } from '../../ui/training/Chunky'
import { shareCard, type ShareCardSpec } from './shareCard'
import { ShareText } from './shareText'
import s from './Share.module.css'

/** The note after a share that wasn't through the sheet. */
export function shareNote(outcome: string): string | undefined {
  if (outcome === 'saved') return t('Image saved. Link copied.')
  if (outcome === 'failed') return t("Couldn't make the image.")
  return undefined
}

export function useShare(spec: () => ShareCardSpec, url: string, filename: string): { share: () => void; busy: boolean; note: string | undefined } {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string>()
  const share = () => {
    if (busy) return
    setBusy(true)
    setNote(undefined)
    const card = spec()
    void shareCard(card, { text: ShareText.message(card), url, filename }).then((outcome) => {
      setBusy(false)
      setNote(shareNote(outcome))
    })
  }
  return { share, busy, note }
}

export function ShareButton({
  spec,
  url = typeof location !== 'undefined' ? location.origin : '',
  filename = 'chessc.png',
  variant = 'chunky',
  testId = 'share',
}: {
  spec: () => ShareCardSpec
  url?: string
  filename?: string
  variant?: 'chunky' | 'round'
  testId?: string
}) {
  const { share, busy, note } = useShare(spec, url, filename)
  if (variant === 'round') {
    return (
      <span className={s.round} data-testid={testId}>
        <RoundButton icon="share" label={t('Share')} onClick={share} />
        {note && <span className={s.toast} role="status">{note}</span>}
      </span>
    )
  }
  return (
    <span className={s.wrap}>
      <ChunkyButton {...CHUNKY_SURFACE} onClick={share} disabled={busy} testId={testId} height={52}>
        <Icon name="share" size={20} />
        <span>{t('Share')}</span>
      </ChunkyButton>
      {note && <span className={s.note} role="status">{note}</span>}
    </span>
  )
}
