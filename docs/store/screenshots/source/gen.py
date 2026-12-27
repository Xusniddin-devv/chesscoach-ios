"""App Store screenshots (6.9", 1320x2868), one set per language.

    python3 gen.py <captures dir> [lang ...]      # captures/<lang>/{home,review,puzzles,bots,profile,coach,paywall}.png

Writes ../<lang>/01.png ... 08.png. Slide 1 is the banner (the coach on the board); slides 2-8
are tilted phones with the coach and a speech bubble (owner's look, 2026-11-25; refreshed
2026-12-05 with a new background, no pill eyebrows, the paywall slide and translations).
Backgrounds: bg/plate-9x16.png (Vertex gemini-3-pro-image, purple graded out) and
bg/knight-hero.png (the coach cut out of the header art).
"""
import os, subprocess, sys

S = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('SHOTS_OUT') or os.path.dirname(S)
CAPS = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(S, 'captures')
CH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

T = {
 'en': dict(
   app='Chess Coach', h1='Your own<br><em>chess coach</em>', sub='It learns from the games you play.',
   l1=('Stockfish 18', 'On your iPhone'), l2=('No ads', 'No tracking'),
   s2=('A coach that<br><em>explains</em> every<br>mistake', 'Hmm. That piece<br>can be taken.', 'Blunder caught'),
   s3=('Game review:<br><em>every move<br>graded</em>', 'Here’s where<br>it turned.', 'Brilliant', 'Blunder'),
   s4=('Your blunders<br>become <em>puzzles</em>', 'You missed this.<br>Try again!', 'From your own games'),
   s5=('A plan for<br><em>each day</em>', 'Ten minutes<br>a day. Let’s go!'),
   s6=('AI bots rated<br><em>600 to 2300</em>', 'Start with Pip.<br>Work up to Vera.'),
   s7=('See what costs<br>you <em>points</em>', 'You miss free<br>captures.'),
   s8=('Pay once,<br><em>keep it forever</em>', 'Monthly, yearly<br>or for life.')),
 'ru': dict(
   app='Chess Coach', h1='Твой личный<br><em>шахматный<br>тренер</em>', sub='Учится на твоих партиях.',
   l1=('Stockfish 18', 'На твоём iPhone'), l2=('Без рекламы', 'Без трекинга'),
   s2=('Тренер, который<br><em>объясняет</em><br>каждую ошибку', 'Хм. Эту фигуру<br>можно взять.', 'Зевок пойман'),
   s3=('Разбор партии:<br><em>каждый ход<br>оценён</em>', 'Вот где всё<br>изменилось.', 'Блестящий', 'Зевок'),
   s4=('Твои зевки<br>становятся<br><em>задачами</em>', 'Ты это упустил.<br>Попробуй снова!', 'Из твоих партий'),
   s5=('План на<br><em>каждый день</em>', 'Десять минут<br>в день. Вперёд!'),
   s6=('ИИ-боты<br><em>от 600 до 2300</em>', 'Начни с Pip.<br>Дойди до Vera.'),
   s7=('Узнай, что<br>стоит тебе<br><em>очков</em>', 'Ты упускаешь<br>бесплатные взятия.'),
   s8=('Плати один раз,<br><em>пользуйся<br>всегда</em>', 'Месяц, год<br>или навсегда.')),
 'es': dict(
   app='Chess Coach', h1='Tu propio<br><em>entrenador<br>de ajedrez</em>', sub='Aprende de las partidas que juegas.',
   l1=('Stockfish 18', 'En tu iPhone'), l2=('Sin anuncios', 'Sin rastreo'),
   s2=('Un entrenador que<br><em>explica</em> cada<br>error', 'Mmm. Esa pieza<br>se puede capturar.', 'Error detectado'),
   s3=('Análisis:<br><em>cada jugada<br>evaluada</em>', 'Aquí cambió<br>la partida.', 'Brillante', 'Error grave'),
   s4=('Tus errores<br>se vuelven<br><em>problemas</em>', 'Se te escapó esto.<br>¡Inténtalo otra vez!', 'De tus propias partidas'),
   s5=('Un plan para<br><em>cada día</em>', 'Diez minutos<br>al día. ¡Vamos!'),
   s6=('Bots con IA<br><em>de 600 a 2300</em>', 'Empieza con Pip.<br>Llega hasta Vera.'),
   s7=('Descubre qué te<br>cuesta <em>puntos</em>', 'Te dejas capturas<br>gratis.'),
   s8=('Paga una vez,<br><em>úsalo siempre</em>', 'Mensual, anual<br>o para siempre.')),
 'hi': dict(
   app='Chess Coach', h1='तुम्हारा अपना<br><em>शतरंज कोच</em>', sub='तुम्हारे खेले गेम से सीखता है।',
   l1=('Stockfish 18', 'तुम्हारे iPhone पर'), l2=('कोई विज्ञापन नहीं', 'कोई ट्रैकिंग नहीं'),
   s2=('ऐसा कोच जो हर<br>गलती <em>समझाए</em>', 'हम्म। यह मोहरा<br>पिट सकता है।', 'ब्लंडर पकड़ा'),
   s3=('गेम रिव्यू:<br><em>हर चाल का<br>ग्रेड</em>', 'यहीं से गेम<br>पलटा।', 'ब्रिलियंट', 'ब्लंडर'),
   s4=('तुम्हारी गलतियाँ<br>बनें <em>पज़ल</em>', 'यह छूट गया था।<br>फिर कोशिश करो!', 'तुम्हारे अपने गेम से'),
   s5=('हर दिन का<br><em>प्लान</em>', 'रोज़ दस मिनट।<br>चलो शुरू करें!'),
   s6=('AI बॉट्स<br><em>600 से 2300</em> तक', 'Pip से शुरू करो।<br>Vera तक पहुँचो।'),
   s7=('देखो किससे<br><em>पॉइंट</em> कटते हैं', 'तुम फ़्री कैप्चर<br>छोड़ देते हो।'),
   s8=('एक बार पेमेंट,<br><em>हमेशा के लिए</em>', 'महीना, साल<br>या हमेशा।')),
 'ko': dict(
   app='Chess Coach', h1='나만의<br><em>체스 코치</em>', sub='내가 둔 게임으로 배워요.',
   l1=('Stockfish 18', 'iPhone에서 바로'), l2=('광고 없음', '추적 없음'),
   s2=('모든 실수를<br><em>설명해 주는</em><br>코치', '음. 그 기물은<br>잡힐 수 있어요.', '블런더 발견'),
   s3=('게임 복기:<br><em>모든 수를<br>평가</em>', '여기서 흐름이<br>바뀌었어요.', '브릴리언트', '블런더'),
   s4=('내 블런더가<br><em>퍼즐</em>로', '이걸 놓쳤어요.<br>다시 해 볼까요?', '내 게임에서 나온 퍼즐'),
   s5=('매일의<br><em>훈련 플랜</em>', '하루 10분.<br>시작해요!'),
   s6=('AI 봇<br><em>600부터 2300까지</em>', 'Pip부터 시작해서<br>Vera까지.'),
   s7=('어디서 점수를<br><em>잃는지</em> 확인', '공짜로 잡을 수 있는<br>기물을 놓쳐요.'),
   s8=('한 번 결제로<br><em>평생 이용</em>', '월간, 연간<br>또는 평생.')),

}

LEAF = ''.join(
    f'<ellipse cx="{cx}" cy="{cy}" rx="16" ry="7" fill="#FF6A1A" transform="rotate({r} {cx} {cy})"/>'
    for cx, cy, r in [(43.3, 170.3, -166.6), (60.4, 159.0, -80.7), (30.9, 144.4, -157.4), (49.5, 135.9, -71.4),
                      (23.5, 117.6, -147.2), (43.4, 112.6, -61.3), (21.2, 90.2, -136.9), (41.6, 88.8, -50.9),
                      (23.7, 62.4, -126.9), (44.0, 64.6, -40.9), (30.8, 34.3, -117.8), (50.5, 39.7, -31.8),
                      (42.4, 5.8, -109.8), (61.2, 13.9, -23.9)])
BRANCH = ('<svg viewBox="-20 -10 120 210" width="92" height="160"><path d="M70 190 Q4 110 52 10" stroke="#FF6A1A" '
          f'stroke-width="4" fill="none" stroke-linecap="round"/>{LEAF}</svg>')

def laurel(top, bottom):
    return (f'<div class="laurel"><div class="lf">{BRANCH}</div><div class="lt"><b>{top}</b><span>{bottom}</span></div>'
            f'<div class="lf r">{BRANCH}</div></div>')

HEAD = ('<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><link rel="stylesheet" href="file://{S}/tilt.css">'
        '<style>{css}</style></head><body>')

def render(lang, name, body, css=''):
    os.makedirs(f'{OUT}/{lang}', exist_ok=True)
    html = f'{S}/.{lang}-{name}.html'
    open(html, 'w').write(HEAD.format(lang=lang, S=S, css=css) + body + '</body></html>')
    subprocess.run([CH, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                    '--window-size=1320,2868', '--virtual-time-budget=8000', '--run-all-compositor-stages-before-draw', f'--screenshot={OUT}/{lang}/{name}.png', f'file://{html}'], capture_output=True)
    os.remove(html)

BANNER = '''
.hero{position:absolute;inset:0;background:url(file://%(S)s/bg/plate-9x16.png) center/cover}
.knight{position:absolute;left:50%%;bottom:940px;height:1050px;transform:translateX(-50%%);filter:drop-shadow(0 30px 40px rgba(0,0,0,.6))}
.shade{position:absolute;inset:0;background:linear-gradient(#0b0c0d 0%%,rgba(11,12,13,.7) 20%%,rgba(11,12,13,0) 36%%,rgba(11,12,13,0) 80%%,rgba(11,12,13,.9) 100%%)}
.top{position:absolute;top:190px;left:60px;right:60px;text-align:center}
.app{display:inline-flex;align-items:center;gap:26px;margin-bottom:56px}
.app img{width:120px;height:120px;border-radius:27px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.app span{font-size:54px;font-weight:700}
.top h1{font-size:124px;letter-spacing:-3px}
.top p{font-size:52px;color:rgba(236,238,238,.72);margin-top:34px;font-weight:500}
.laurels{position:absolute;bottom:150px;left:0;right:0;display:flex;justify-content:center;gap:50px}
.laurel{display:flex;align-items:center;gap:6px}
.lf.r{transform:scaleX(-1)}
.lt{text-align:center;display:flex;flex-direction:column;min-width:300px;max-width:360px}
.lt b{font-size:48px;font-weight:800;line-height:1.1}
.lt span{font-size:32px;color:rgba(236,238,238,.75);margin-top:8px;font-weight:600}
''' % {'S': S}

def tilt(lang, name, h1, shot, mascot, bubble, chips='', flip=False, rot='rotateY(-16deg) rotateX(8deg) rotateZ(-7deg)',
         px=330, py=820, mx=-30, my=2180, ms=640, bx=70, by=1930, side='tl'):
    render(lang, name, f'''<div class="bg{' flip' if flip else ''}"></div><div class="grid"></div>
<div class="cap"><h1>{h1}</h1></div>
<div class="stage"><div class="phone" style="left:{px}px;top:{py}px;transform:{rot}"><img src="file://{CAPS}/{lang}/{shot}.png"></div></div>
{chips}
<img class="mascot" src="file://{S}/coach-{mascot}@3x.png" style="left:{mx}px;top:{my}px;width:{ms}px">
<div class="bubble {side}" style="left:{bx}px;top:{by}px">{bubble}</div>''')

def chip(x, y, color, glyph, text):
    return f'<div class="chip" style="left:{x}px;top:{y}px"><div class="dot" style="background:{color}">{glyph}</div>{text}</div>'

RIGHT = dict(flip=True, rot='rotateY(16deg) rotateX(8deg) rotateZ(7deg)', px=120, mx=710, my=2180, bx=560, by=1930, side='tr')

for lang, t in T.items():
    if sys.argv[2:] and lang not in sys.argv[2:]:
        continue
    render(lang, '01', f'''<div class="hero"></div><img class="knight" src="file://{S}/bg/knight-hero.png"><div class="shade"></div>
<div class="top"><div class="app"><img src="file://{S}/icon.png"><span>{t['app']}</span></div>
<h1>{t['h1']}</h1><p>{t['sub']}</p></div>
<div class="laurels">{laurel(*t['l1'])}{laurel(*t['l2'])}</div>''', BANNER)
    # Order for 1.5 ASO (2026-12-28): the first three show in search results, so game review and
    # puzzles follow the banner. Each slide keeps its own tilt side (RIGHT or left) from before.
    h, b, c1, c2 = t['s3']; tilt(lang, '02', h, 'review', 'thinking', b,
                                 chip(80, 1020, '#26C2A3', '!!', c1) + chip(760, 1240, '#FF3B46', '??', c2), **RIGHT)
    h, b, c = t['s4']; tilt(lang, '03', h, 'puzzles', 'neutral', b, chip(560, 760, '#FF6A1A', '♞', c))
    h, b = t['s5']; tilt(lang, '04', h, 'home', 'pleased', b, **RIGHT)
    h, b, c = t['s2']; tilt(lang, '05', h, 'coach', 'concerned', b, chip(640, 1420, '#FF3B46', '??', c))
    h, b = t['s7']; tilt(lang, '06', h, 'profile', 'thinking', b, **RIGHT)
    h, b = t['s6']; tilt(lang, '07', h, 'bots', 'neutral', b)
    h, b = t['s8']; tilt(lang, '08', h, 'paywall', 'pleased', b)
    print(lang)
