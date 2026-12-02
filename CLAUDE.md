# Účtenka – elektronický doklad z QR kódu

Statická stránka (GitHub Pages, `https://brunobeee.github.io/uctenka/`), která zobrazí účtenku
z pokladny „Pokladna“ (sesterský projekt `~/Documents/Claude/pos`). Pokladna ukáže QR kód s odkazem
`…/uctenka/#<payload>`, zákazník ho naskenuje a stránka účtenku vykreslí jen v telefonu.

- Formát dat: `FORMAT.md` (zrcadlo `docs/uctenka-format.md` z repozitáře pos – měnit obě kopie).
- `index.html` – vzhled (inline CSS), přísná CSP, žádné externí zdroje ani analytika.
- `receipt.mjs` – dekódování, kontrola, formátování a vykreslení (jen `textContent`, data jsou nedůvěryhodná).
- Testy: `node --test` (Node 18+).
- Lokálně: `python3 -m http.server 8765` → `http://localhost:8765/#<payload>`.
- Komunikace česky, srozumitelně – uživatel není programátor na plný úvazek.
