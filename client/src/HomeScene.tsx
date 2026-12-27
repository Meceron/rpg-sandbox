// The picture of the home page: a camp at night under the mountains, and the one who stands at its fire. All of it is our own drawing.
import { memo } from 'react';
import type { FigureKind } from './homeChoice';

const STARS =
  'M663 77h2.2M1333 24h1.6M1097 48h2.2M1193 29h2.8M439 19h1.6M888 214h1.6M492 46h2.8M869 30h2.8M253 114h2.8M1284 298h1.6M1181 299h2.2M101 113h1.6M1140 68h2.2M858 73h2.8M241 292h2.2M1147 92h1.6M1191 292h2.8M384 190h1.6M1121 32h2.8M122 316h1.6M1016 272h2.2M643 238h2.8M928 185h2.2M508 92h2.8M499 41h2.8M614 268h2.2M703 229h2.2M1247 37h1.6M1048 214h1.6M700 77h2.2M863 20h2.8M158 285h2.8M642 174h2.8M717 304h2.2M1187 233h1.6M191 138h2.2M1427 33h1.6M1436 158h2.8M1183 228h2.2M790 177h1.6M945 181h1.6M1251 59h2.2M120 111h2.2M264 126h2.2M800 254h1.6M340 229h2.2M1125 142h1.6M881 281h2.2M850 183h2.8M779 118h1.6M169 90h1.6M475 119h1.6M993 301h1.6M538 144h1.6M298 214h2.8M756 312h2.8M652 64h2.8M1055 316h2.8M1384 27h2.2M1393 286h2.2M815 204h2.2M212 246h2.8M820 31h1.6M137 106h2.2M332 56h2.2M1230 26h1.6M0 290h1.6M1098 51h2.2M1256 13h1.6M425 314h2.2M304 324h2.2M711 308h2.2M971 62h1.6M999 238h2.2M990 159h1.6M295 52h2.8M701 135h2.2M1417 82h2.8M47 105h2.8M740 75h2.8';

/** The night behind the page. */
export const HomeScene = memo(function HomeScene() {
  return (
    <svg className="home-scene" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <linearGradient id="home-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b1434" />
          <stop offset=".55" stopColor="#2d4a78" />
          <stop offset=".72" stopColor="#c77b4a" />
        </linearGradient>
        <radialGradient id="home-glow">
          <stop offset="0" stopColor="#ffb347" stopOpacity=".7" />
          <stop offset="1" stopColor="#ffb347" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1440" height="900" fill="url(#home-sky)" />
      <path d={STARS} stroke="#fff" strokeWidth="2.2" strokeOpacity=".8" />
      <path d="M985 84a48 48 0 1 0 58 62a40 40 0 0 1-58-62z" fill="#e9f0ff" />
      <path d="M0 620L150 420 250 520 420 330 560 500 690 400 820 520 980 340 1130 500 1270 410 1440 560V900H0z" fill="#33466b" />
      <path d="M420 330l-60 68 40-12 24 26 30-30 34 14zM980 340l-56 62 36-10 26 24 28-28 34 12z" fill="#c9d8f2" />
      <path d="M0 700C200 590 340 640 520 620s330-60 520-10 280 0 400 40V900H0z" fill="#1e3324" />
      <path
        d="M0 900V560l26 60-14 0 30 66-16 0 34 70-20 0 44 144zM120 900l34-110-20 0 34-74-18 0 32-76 32 76-18 0 34 74-20 0 34 110zM1440 900V540l-28 64 16 0-32 70 18 0-36 74 22 0-46 152zM1220 900l34-110-20 0 34-74-18 0 32-76 32 76-18 0 34 74-20 0 34 110z"
        fill="#0d1a14"
      />
      <path d="M0 790c300-60 1100-60 1440 0v110H0z" fill="#16241a" />
      <ellipse cx="790" cy="760" rx="440" ry="180" fill="url(#home-glow)" />
    </svg>
  );
});

/** The camp fire beside the figure. */
export const CampFire = () => (
  <svg className="camp-fire" viewBox="0 0 60 50" aria-hidden>
    <path d="M12 46L48 30M12 30l36 16" stroke="#6b4722" strokeWidth="7" strokeLinecap="round" />
    <path className="flame" d="M30 2c3 12 14 15 14 26a14 14 0 01-28 0C16 17 27 14 30 2z" fill="#e8772b" />
    <path className="flame" d="M30 18c2 5 7 7 7 12a7 7 0 01-14 0c0-5 5-7 7-12z" fill="#ffd24a" />
  </svg>
);

const GOLD = '#e0b75e';
const DARK = '#1a120b';

/** A face in the shade of a hood: no race can be read from it, so it fits every hero without a picture. */
const Hood = ({ color, eyes }: { color: string; eyes: string }) => (
  <>
    <path d="M150 58c-46 0-64 42-64 86 0 28 8 48 20 64h88c12-16 20-36 20-64 0-44-18-86-64-86z" fill={color} />
    <path d="M150 58c-46 0-64 42-64 86 0 28 8 48 20 64h14c-14-30-18-90 30-150z" fill="#000" opacity=".22" />
    <path d="M150 92c-30 0-38 26-38 52 0 28 16 48 38 54 22-6 38-26 38-54 0-26-8-52-38-52z" fill="#0b0806" stroke={GOLD} strokeWidth="4" />
    <circle cx="137" cy="146" r="4.500" fill={eyes} />
    <circle cx="163" cy="146" r="4.500" fill={eyes} />
  </>
);

const Robe = ({ color, book }: { color: string; book?: boolean }) => (
  <>
    {!book && (
      <>
        <path d="M240 118L222 478" stroke="#5e3f1f" strokeWidth="9" strokeLinecap="round" />
        <circle cx="242" cy="86" r="42" fill="#7fd8ff" opacity=".22" />
        <path d="M242 54l17 30-17 34-17-34z" fill="#8fe3ff" stroke="#e9fbff" strokeWidth="2" />
        <path d="M220 118c-8-20 0-42 7-50M264 116c8-20 0-42-7-48" stroke="#c79c55" strokeWidth="6" fill="none" />
      </>
    )}
    <path d="M96 196C62 290 52 400 44 470c70 14 150 14 214 0-8-70-20-180-54-274z" fill={color} />
    <path d="M150 196c-16 90-22 190-22 284h46c2-94-8-194-24-284z" fill="#000" opacity=".35" />
    <path d="M128 480c0-96 8-196 20-274M176 480c0-96-10-196-24-274" stroke={GOLD} strokeWidth="5" fill="none" />
    <path d="M44 470c70 14 150 14 214 0l-2-16c-66 13-146 13-210 0z" fill={GOLD} />
    <path d="M94 200c-34 36-46 92-36 134l36 8c0-42 8-84 26-116z" fill={color} />
    <path d="M94 200c-34 36-46 92-36 134l36 8c0-42 8-84 26-116z" fill="#fff" opacity=".12" />
    <path d="M206 200c30 20 40 56 34 88l-36 12c-6-34-12-54-26-74z" fill={color} />
    <path d="M206 200c30 20 40 56 34 88l-36 12c-6-34-12-54-26-74z" fill="#fff" opacity=".12" />
    <path d="M104 278h92" stroke={GOLD} strokeWidth="9" />
    <circle cx="150" cy="278" r="11" fill="#8fe3ff" stroke="#4a3218" strokeWidth="3" />
    <path d="M78 214c14-22 44-30 72-30s58 8 72 30c-20 20-46 26-72 26s-52-6-72-26z" fill="#c79c55" stroke="#4a3218" strokeWidth="3" />
    <Hood color={color} eyes={book ? '#ffd24a' : '#7fe0ff'} />
    {book ? (
      <>
        <path d="M150 306c-20-14-46-16-72-10v62c26-6 52-4 72 10 20-14 46-16 72-10v-62c-26-6-52-4-72 10z" fill="#6b2a17" stroke={DARK} strokeWidth="3" />
        <path d="M150 302c-18-12-40-14-64-9v56c24-5 46-3 64 9 18-12 40-14 64-9v-56c-24-5-46-3-64 9z" fill="#eadcb6" />
        <path
          d="M150 302v56M98 308c14-2 28 0 40 5M98 322c14-2 28 0 40 5M202 308c-14-2-28 0-40 5M202 322c-14-2-28 0-40 5"
          stroke="#7a5a2a"
          strokeWidth="2.500"
          fill="none"
        />
        <circle cx="76" cy="338" r="13" fill="#3a2a1c" />
        <circle cx="224" cy="338" r="13" fill="#3a2a1c" />
      </>
    ) : (
      <circle cx="230" cy="296" r="14" fill="#3a2a1c" />
    )}
  </>
);

const Mail = ({ color }: { color: string }) => (
  <>
    <path d="M96 200C70 300 66 390 60 462h180c-6-72-10-162-36-262z" fill={color} />
    <path d="M96 200C70 300 66 390 60 462h180c-6-72-10-162-36-262z" fill="#000" opacity=".3" />
    <path d="M112 330l-6 146h38l4-130zM188 330l6 146h-38l-4-130z" fill="#7d858c" stroke={DARK} strokeWidth="3" />
    <path d="M106 396h40M194 396h-40" stroke={GOLD} strokeWidth="6" />
    <path d="M94 200h112l-8 110c-30 14-66 14-96 0z" fill="#a3abb2" stroke={DARK} strokeWidth="3" />
    <path d="M150 200v118M100 262c30 14 70 14 100 0" stroke="#5c646b" strokeWidth="4" fill="none" />
    <path d="M100 306l-8 60 34-14 24 26 24-26 34 14-8-60c-30 14-70 14-100 0z" fill={color} stroke={DARK} strokeWidth="3" />
    <path d="M100 306c30 14 70 14 100 0" stroke={GOLD} strokeWidth="8" fill="none" />
    <path d="M206 210c22 22 30 50 30 84h-28c0-26-6-46-16-62z" fill="#7d858c" stroke={DARK} strokeWidth="3" />
    <path d="M224 300L238 112" stroke="#d6dee4" strokeWidth="13" />
    <path d="M231 119l8-28 6 29z" fill="#d6dee4" />
    <path d="M202 290l46 5" stroke={GOLD} strokeWidth="10" strokeLinecap="round" />
    <path d="M222 300l-3 32" stroke="#4a3218" strokeWidth="10" strokeLinecap="round" />
    <circle cx="222" cy="308" r="13" fill="#5c646b" stroke={DARK} strokeWidth="2" />
    <path d="M44 240c24-2 42-8 54-18 12 10 30 16 54 18 2 72-18 116-54 140-36-24-56-68-54-140z" fill={color} stroke={GOLD} strokeWidth="7" />
    <path d="M98 250v104M66 286h64" stroke={GOLD} strokeWidth="9" />
    <path d="M58 226c0-34 22-52 52-46l6 40c-20 10-38 12-58 6zM242 226c0-34-22-52-52-46l-6 40c20 10 38 12 58 6z" fill="#b9c1c8" stroke={DARK} strokeWidth="3" />
    <path d="M150 78c-36 0-46 28-46 58v34l30 30h32l30-30v-34c0-30-10-58-46-58z" fill="#a3abb2" stroke={DARK} strokeWidth="3" />
    <path d="M112 134h32l6 8 6-8h32v16h-28l-4 40h-12l-4-40h-28z" fill="#0b0806" />
    <path d="M150 78v54" stroke={GOLD} strokeWidth="7" />
    <path d="M150 80c-6-34 10-52 44-50-8 10-6 18 4 24-22 0-34 8-40 28z" fill={color} stroke={DARK} strokeWidth="3" />
  </>
);

const Leather = ({ color }: { color: string }) => (
  <>
    <path d="M92 196C60 290 58 380 50 452l44-14 20 22 36-18 36 18 20-22 44 14c-8-72-10-162-42-256z" fill={color} />
    <path d="M92 196C60 290 58 380 50 452l44-14 20 22 36-18 36 18 20-22 44 14c-8-72-10-162-42-256z" fill="#000" opacity=".4" />
    <path d="M110 320l-4 100h38l6-84 6 84h38l-4-100z" fill="#4b3a27" />
    <path d="M106 400l-6 78h44l2-78zM194 400l6 78h-44l-2-78z" fill="#2c2015" stroke="#6b4a24" strokeWidth="3" />
    <path d="M98 200h104l-4 134c-30 12-66 12-96 0z" fill="#6b4a24" stroke={DARK} strokeWidth="3" />
    <path d="M114 206l70 124M186 206l-70 124" stroke="#3a2814" strokeWidth="9" />
    <path d="M100 312h100" stroke="#3a2814" strokeWidth="13" />
    <rect x="138" y="302" width="24" height="20" fill={GOLD} stroke="#4a3218" strokeWidth="3" />
    <path
      d="M96 206c-22 26-32 62-26 100l28 4c0-34 4-62 14-84zM204 206c22 26 32 62 26 100l-28 4c0-34-4-62-14-84z"
      fill="#5a3f20"
      stroke={DARK}
      strokeWidth="3"
    />
    <path d="M246 126c52 80 52 260-8 336" stroke="#8a5a2a" strokeWidth="9" fill="none" strokeLinecap="round" />
    <path d="M246 126L218 300l20 162" stroke="#e9e0c8" strokeWidth="2" fill="none" />
    <circle cx="82" cy="316" r="13" fill="#2c2015" />
    <circle cx="218" cy="314" r="13" fill="#2c2015" />
    <path d="M80 212c16-20 42-26 70-26s54 6 70 26c-20 22-44 30-70 30s-50-8-70-30z" fill={color} stroke={DARK} strokeWidth="3" />
    <Hood color={color} eyes="#ffd9a0" />
  </>
);

/** Who stands at the fire: drawn by what the class wears, the DM is the one with the book. */
export function Figure({ kind, color }: { kind: FigureKind; color: string }) {
  return (
    <svg className="home-figure" viewBox="20 20 270 480" aria-hidden>
      <ellipse cx="150" cy="478" rx="112" ry="16" opacity=".5" />
      {kind === 'mail' ? <Mail color={color} /> : kind === 'leather' ? <Leather color={color} /> : <Robe color={color} book={kind === 'teller'} />}
    </svg>
  );
}
