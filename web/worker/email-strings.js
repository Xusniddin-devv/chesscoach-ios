// The weekly email's words in the app's five languages. Keys are the English text, as in the
// app's t() catalog; most translations are the app's own (src/i18n, the iOS String Catalogs),
// copied here because the worker has no access to the generated tables. The rest are new to the
// email. Plural entries pick their form with Intl.PluralRules from the first number.

/** @typedef {string | Partial<Record<Intl.LDMLPluralRule, string>>} Entry */

/** @type {Record<string, Partial<Record<'en' | 'uz' | 'ru' | 'es' | 'hi', Entry>>>} */
export const EMAIL_STRINGS = {
  // Subject
  'Your week: %lld games': {
    en: { one: 'Your week: %lld game', other: 'Your week: %lld games' },
    uz: 'Haftang: %lld ta oʻyin',
    ru: { one: 'Твоя неделя: %lld партия', few: 'Твоя неделя: %lld партии', many: 'Твоя неделя: %lld партий', other: 'Твоя неделя: %lld партии' },
    es: { one: 'Tu semana: %lld partida', other: 'Tu semana: %lld partidas' },
    hi: 'तुम्हारा हफ़्ता: %lld गेम',
  },
  'Your week in chess': { uz: 'Shaxmatdagi haftang', ru: 'Твоя шахматная неделя', es: 'Tu semana de ajedrez', hi: 'तुम्हारा शतरंज हफ़्ता' },

  // Body (app strings)
  "Here's your week.": { uz: 'Mana haftang.', ru: 'Вот твоя неделя.', es: 'Aquí está tu semana.', hi: 'यह रहा तुम्हारा हफ़्ता।' },
  Games: { uz: 'Oʻyinlar', ru: 'Партии', es: 'Partidas', hi: 'गेम' },
  'Average accuracy': { uz: 'Oʻrtacha aniqlik', ru: 'Средняя точность', es: 'Precisión media', hi: 'औसत सटीकता' },
  'Your rating': { uz: 'Reytinging', ru: 'Твой рейтинг', es: 'Tu puntuación', hi: 'तुम्हारी रेटिंग' },
  'Puzzle Rush': { uz: 'Pazl Rush', ru: 'Puzzle Rush', es: 'Puzzle Rush', hi: 'पज़ल रश' },
  Best: { uz: 'Eng yaxshi', ru: 'Лучший', es: 'Mejor', hi: 'बेस्ट' },
  '%lld wins': {
    en: { one: '%lld win', other: '%lld wins' },
    uz: '%lld gʻalaba',
    ru: { one: '%lld победа', few: '%lld победы', many: '%lld побед', other: '%lld победы' },
    es: { one: '%lld victoria', other: '%lld victorias' },
    hi: '%lld जीत',
  },
  '%lld draws': {
    en: { one: '%lld draw', other: '%lld draws' },
    uz: '%lld durang',
    ru: { one: '%lld ничья', few: '%lld ничьи', many: '%lld ничьих', other: '%lld ничьи' },
    es: '%lld tablas',
    hi: '%lld ड्रॉ',
  },
  '%lld day streak': {
    en: '%lld day streak',
    uz: '%lld kun ketma-ket',
    ru: { one: '%lld день подряд', few: '%lld дня подряд', many: '%lld дней подряд', other: '%lld дня подряд' },
    es: { one: 'Racha de %lld día', other: 'Racha de %lld días' },
    hi: '%lld दिन की स्ट्रीक',
  },
  // The mistake themes (motifTitle) and what to do (motifAdvice), src/core/profile/ProfileStats.ts
  'Leaving pieces undefended': { uz: 'Donalarni himoyasiz qoldirish', ru: 'Фигуры без защиты', es: 'Dejar piezas sin defender', hi: 'मोहरे बिना बचाव के छोड़ना' },
  'Missing checkmates': { uz: 'Motni koʻrmaslik', ru: 'Упущенные маты', es: 'No ver los mates', hi: 'चेकमेट न देख पाना' },
  'Allowing checkmate': { uz: 'Motga yoʻl qoʻyish', ru: 'Допущенные маты', es: 'Permitir mates', hi: 'चेकमेट होने देना' },
  'Walking into forks': { uz: 'Vilkaga tushish', ru: 'Попадание под вилки', es: 'Caer en ataques dobles', hi: 'फोर्क में फँसना' },
  'Missing free captures': { uz: 'Tekin donani olmaslik', ru: 'Упущенные бесплатные взятия', es: 'No ver capturas gratis', hi: 'मुफ़्त कैप्चर छोड़ना' },
  'Queen out too early': { uz: 'Farzinni erta chiqarish', ru: 'Ранний выход ферзя', es: 'Dama fuera demasiado pronto', hi: 'वज़ीर बहुत जल्दी बाहर' },
  'Before you let go of a piece, check that it is protected on its new square.': {
    uz: 'Donani qoʻyib yuborishdan oldin yangi katakda himoyalanganini tekshir.',
    ru: 'Прежде чем отпустить фигуру, проверь, защищена ли она на новом поле.',
    es: 'Antes de soltar una pieza, comprueba que esté protegida en su nueva casilla.',
    hi: 'मोहरा छोड़ने से पहले देख लो कि नए खाने पर वह सुरक्षित है।',
  },
  'When the enemy king is short of squares, look at every check first.': {
    uz: 'Raqib shohining kataklari kam boʻlsa, avval barcha shaxlarni koʻrib chiq.',
    ru: 'Когда у вражеского короля мало полей, сначала проверь все шахи.',
    es: 'Cuando al rey rival le falten casillas, mira primero todos los jaques.',
    hi: 'जब विरोधी राजा के पास खाने कम हों, तो पहले हर चेक देखो।',
  },
  'Before each move, ask which checks your opponent will have next.': {
    uz: 'Har yurishdan oldin oʻzingdan soʻra: keyin raqibda qanday shaxlar boʻladi?',
    ru: 'Перед каждым ходом спрашивай себя, какие шахи будут у соперника.',
    es: 'Antes de cada jugada, pregúntate qué jaques tendrá tu rival después.',
    hi: 'हर चाल से पहले सोचो कि अगली बार विरोधी के पास कौन-से चेक होंगे।',
  },
  'Watch for knight and queen moves that could attack two of your pieces at once.': {
    uz: 'Bir yoʻla ikki donangga hujum qilishi mumkin boʻlgan ot va farzin yurishlaridan ehtiyot boʻl.',
    ru: 'Следи за ходами коня и ферзя, которые могут атаковать сразу две твои фигуры.',
    es: 'Vigila las jugadas de caballo y dama que puedan atacar dos de tus piezas a la vez.',
    hi: 'घोड़े और वज़ीर की ऐसी चालों पर नज़र रखो जो एक साथ तुम्हारे दो मोहरों पर हमला कर सकें।',
  },
  'Each turn, look at what you can take before anything else.': {
    uz: 'Har navbatda avvalo nimani urib olish mumkinligiga qara.',
    ru: 'Каждый ход в первую очередь смотри, что можно взять.',
    es: 'En cada turno, mira primero qué puedes capturar.',
    hi: 'हर बार सबसे पहले देखो कि तुम क्या मार सकते हो।',
  },
  'In the first moves, develop knights and bishops before the queen.': {
    uz: 'Ilk yurishlarda farzindan oldin ot va fillarni chiqar.',
    ru: 'В первых ходах выводи коней и слонов раньше ферзя.',
    es: 'En las primeras jugadas, desarrolla caballos y alfiles antes que la dama.',
    hi: 'शुरुआती चालों में वज़ीर से पहले घोड़े और ऊँट डेवलप करो।',
  },

  // Body (new for the email)
  '%lld losses': {
    en: { one: '%lld loss', other: '%lld losses' },
    uz: '%lld magʻlubiyat',
    ru: { one: '%lld поражение', few: '%lld поражения', many: '%lld поражений', other: '%lld поражения' },
    es: { one: '%lld derrota', other: '%lld derrotas' },
    hi: '%lld हार',
  },
  '%@ this week': { uz: 'bu hafta %@', ru: '%@ за неделю', es: '%@ esta semana', hi: 'इस हफ़्ते %@' },
  'Puzzles solved': { uz: 'Yechilgan pazllar', ru: 'Решено задач', es: 'Problemas resueltos', hi: 'हल किए पज़ल' },
  'Day streak': { uz: 'Ketma-ket kunlar', ru: 'Дней подряд', es: 'Racha de días', hi: 'दिन की स्ट्रीक' },
  'Work on this': { uz: 'Shu ustida ishla', ru: 'Над чем поработать', es: 'Trabaja en esto', hi: 'इस पर काम करो' },
  'Line to fix': { uz: 'Tuzatiladigan variant', ru: 'Линия для исправления', es: 'Línea por corregir', hi: 'सुधारने वाली लाइन' },
  'A quiet week. One game today and you are back in it.': {
    uz: 'Sokin hafta boʻldi. Bugun bitta oʻyin oʻyna, yana izga tushasan.',
    ru: 'Тихая неделя. Сыграй сегодня одну партию, и ты снова в деле.',
    es: 'Semana tranquila. Una partida hoy y vuelves al ritmo.',
    hi: 'शांत हफ़्ता रहा। आज एक गेम खेलो और फिर से लय में आ जाओ।',
  },
  'Train now': { uz: 'Mashqni boshlash', ru: 'К тренировке', es: 'Entrenar ahora', hi: 'अभी ट्रेनिंग करो' },
  'You get this because you turned on the weekly report in ChessC.': {
    uz: 'Bu xat sen ChessC’da haftalik hisobotni yoqqaning uchun keldi.',
    ru: 'Это письмо пришло, потому что в ChessC включён еженедельный отчёт.',
    es: 'Recibes esto porque activaste el informe semanal en ChessC.',
    hi: 'यह ईमेल इसलिए आया क्योंकि तुमने ChessC में साप्ताहिक रिपोर्ट चालू की है।',
  },
  Unsubscribe: { uz: 'Obunani bekor qilish', ru: 'Отписаться', es: 'Darse de baja', hi: 'अनसब्सक्राइब करो' },

  // The unsubscribe page
  'Weekly report turned off': { uz: 'Haftalik hisobot oʻchirildi', ru: 'Еженедельный отчёт отключён', es: 'Informe semanal desactivado', hi: 'साप्ताहिक रिपोर्ट बंद हो गई' },
  'No more weekly emails. Your email address and weekly numbers are deleted.': {
    uz: 'Endi haftalik xat kelmaydi. Email manziling va haftalik raqamlar oʻchirildi.',
    ru: 'Больше никаких еженедельных писем. Твой адрес и недельные цифры удалены.',
    es: 'No recibirás más correos semanales. Tu dirección y tus números de la semana se han borrado.',
    hi: 'अब साप्ताहिक ईमेल नहीं आएँगे। तुम्हारा ईमेल पता और हफ़्ते के आँकड़े मिटा दिए गए हैं।',
  },
  'You can turn it on again in Settings.': {
    uz: 'Uni Sozlamalarda qayta yoqish mumkin.',
    ru: 'Включить снова можно в настройках.',
    es: 'Puedes volver a activarlo en Ajustes.',
    hi: 'इसे सेटिंग्स में फिर से चालू कर सकते हो।',
  },
  'Back to ChessC': { uz: 'ChessC’ga qaytish', ru: 'Вернуться в ChessC', es: 'Volver a ChessC', hi: 'ChessC पर वापस जाओ' },
}

const PLACEHOLDER = /%(?:(\d+)\$)?(@|lld|%)/g

/**
 * The text in `lang`, English when there is none, with `%@` / `%lld` filled in.
 * @param {string} lang @param {string} key @param {...(string | number)} args
 */
export function tr(lang, key, ...args) {
  const entry = EMAIL_STRINGS[key]?.[/** @type {'en'} */ (lang)] ?? EMAIL_STRINGS[key]?.en ?? key
  let template = entry
  if (typeof entry !== 'string') {
    const n = args.find((a) => typeof a === 'number')
    const rule = typeof n === 'number' ? new Intl.PluralRules(lang).select(n) : 'other'
    template = entry[rule] ?? entry.other ?? key
  }
  let next = 0
  return /** @type {string} */ (template).replace(PLACEHOLDER, (_m, pos, kind) => {
    if (kind === '%') return '%'
    const v = args[pos !== undefined ? Number(pos) - 1 : next++]
    return v === undefined ? '' : String(v)
  })
}
