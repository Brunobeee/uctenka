# Účtenka

Elektronická účtenka pro pokladnu prodejního stánku. Pokladna na přání zákazníka ukáže QR kód
s odkazem na tuto stránku; po naskenování se v telefonu zobrazí doklad o prodeji (prodávající,
IČO, položky, sleva, celkem, způsob platby, případně údaje EET). Doklad jde uložit jako PDF
(tlačítko **Uložit / vytisknout**) nebo poslat dál (**Sdílet odkaz**).

Formát odkazu je popsaný v [FORMAT.md](FORMAT.md).

## Soukromí

Všechny údaje o nákupu jsou jen v samotném odkazu, za znakem `#`. Tuto část adresy prohlížeč
nikdy neposílá na server – GitHub Pages dostane jen požadavek na stránku samotnou. Účtenka se
dekóduje a vykreslí přímo v telefonu. Stránka nepoužívá žádné cizí skripty, fonty ani analytiku
a přísná bezpečnostní politika (CSP) jí jakékoli další síťové požadavky zakazuje.

## Spuštění na počítači

```sh
python3 -m http.server 8765
```

Pak otevřete například ukázku z testovacího vektoru:

<http://localhost:8765/#1.JY87TsNAEIavspqWtTQz6_WrM6FASHRAQeTCeB0lsmOjxKQwQuICVJRULilyhFSbk3ASxtDMP-9v5hX2kC3hvvHT2PQHf1L7wU9d3YAGYhPaKE7EvWr7l7WfFGkVIStEdbnreig0DJABI0cBcYB8R2FmbIZ4gSRWJjuphwmTSeNYwq2EDwLozx-dP6pht_7fpGEjdywh75w_tjOetcVCL-H6cP4aXQmaNPFf5mbT-W_18_6ptv7k2n4uGSzkmBYytqihEjWiTmh5U9XKqLFULJRnyVSi9fy1qYwr05UNwtKJ4RUFpY1MkCZRGfFThXHqpHfxmFhLSDbGUFgJabjNFwTF2y8>

(Soubor nejde otevřít přímo dvojklikem – moduly JavaScriptu potřebují běžet přes http.)

## Testy

```sh
node --test
```

Potřeba je Node 18 nebo novější.

## Zveřejnění na GitHub Pages

1. Repozitář `uctenka` na GitHubu, nahrát větev `main`.
2. Settings → Pages → Source: *Deploy from a branch*, větev `main`, složka `/ (root)`.
3. Vlastní doména: Settings → Pages → Custom domain `uctenka.laserbabik.cz` (soubor `CNAME`),
   v DNS (Cloudflare) záznam `CNAME uctenka → brunobeee.github.io` **bez proxy** (šedý mráček),
   pak zapnout *Enforce HTTPS*.
4. Stránka pak běží na <https://uctenka.laserbabik.cz/>; staré odkazy `brunobeee.github.io/uctenka/`
   GitHub přesměruje (část za `#` prohlížeč zachová). Soubor `.nojekyll` vypíná zpracování Jekyllem.

Ukázkový odkaz po zveřejnění:

<https://uctenka.laserbabik.cz/#1.JY87TsNAEIavspqWtTQz6_WrM6FASHRAQeTCeB0lsmOjxKQwQuICVJRULilyhFSbk3ASxtDMP-9v5hX2kC3hvvHT2PQHf1L7wU9d3YAGYhPaKE7EvWr7l7WfFGkVIStEdbnreig0DJABI0cBcYB8R2FmbIZ4gSRWJjuphwmTSeNYwq2EDwLozx-dP6pht_7fpGEjdywh75w_tjOetcVCL-H6cP4aXQmaNPFf5mbT-W_18_6ptv7k2n4uGSzkmBYytqihEjWiTmh5U9XKqLFULJRnyVSi9fy1qYwr05UNwtKJ4RUFpY1MkCZRGfFThXHqpHfxmFhLSDbGUFgJabjNFwTF2y8>
