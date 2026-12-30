// The destructive choice of a confirmation (iOS `role: .destructive`): danger-coloured text on
// `surface2`, so it never reads as the screen's primary action.
import s from './PlayScreen.module.css'

export function DangerButton({ title, onClick, testId }: { title: string; onClick: () => void; testId?: string }) {
  return (
    <button type="button" className={s.danger} onClick={onClick} data-testid={testId}>
      {title}
    </button>
  )
}
