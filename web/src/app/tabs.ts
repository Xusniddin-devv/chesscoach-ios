// The four tabs, shared by the phone tab bar and the desktop sidebar.
import { t } from '../i18n'

export const TABS = [
  { path: '/', icon: 'tab-home', title: () => t('Home') },
  { path: '/puzzles', icon: 'tab-puzzle', title: () => t('Puzzles') },
  { path: '/learn', icon: 'tab-learn', title: () => t('Learn') },
  { path: '/you', icon: 'tab-profile', title: () => t('You') },
] as const
