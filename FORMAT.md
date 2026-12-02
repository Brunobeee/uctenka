<!-- Zrcadleno z repozitáře pos: docs/uctenka-format.md. Při změně formátu upravit obě kopie. -->

# Elektronická účtenka v QR kódu – formát v1

Na přání zákazníka ukáže pokladna QR kód s adresou
`<base_url>#<payload>`, např. `https://brunobeee.github.io/uctenka/#1.eJx…`.
Stránka (projekt `~/Documents/Claude/uctenka`, GitHub Pages) účtenku vykreslí **jen v prohlížeči**.
Část za `#` se nikdy neposílá na server – nikde se nic neukládá.

## Payload
`<verze>.<data>`, kde verze = `1` a data = **base64url bez `=`** z **deflate-raw** (RFC 1951)
UTF-8 JSON. V prohlížeči: `CompressionStream('deflate-raw')` / `DecompressionStream('deflate-raw')`.

## JSON (krátké klíče kvůli velikosti QR)
```json
{
  "s": ["Ukázkový stánek", "12345678", "Dlouhá 1, 602 00 Brno"],
  "t": "2026-12-02T14:35:00+01:00",
  "n": "48213977",
  "m": "Vánoční trh Brno",
  "i": [["Andílek", 2, 50], ["Hvězda", 1, 120], ["Jiné – mýdlo", 1, 30]],
  "l": 250,
  "c": 230,
  "d": "Akce 3 za 2",
  "p": "c",
  "e": ["3c3da9f5-4ad5-42f1-a563-986a62bc079d", "CZ8551015704", 181, "MAC1"]
}
```
| klíč | povinný | význam |
|---|---|---|
| `s` | ano | prodávající: [jméno/název, IČO, sídlo]; prázdný řetězec = nevyplněno |
| `t` | ano | datum a čas prodeje, ISO 8601 s časovou zónou |
| `n` | ano | číslo prodeje (variabilní symbol) jako text |
| `m` | ne | místo prodeje (název trhu) |
| `i` | ano | položky: [název, ks, cena za kus v Kč (celé číslo)] |
| `l` | ano | součet podle ceníku (Kč) |
| `c` | ano | zaplaceno celkem (Kč) – rozhoduje; rozdíl `l − c` = sleva |
| `d` | ne | text slevy / akce |
| `p` | ano | platba: `h` hotovost, `c` karta / QR platba |
| `e` | ne | EET: [POK, DIČ/EIČ, číslo provozovny, označení pokladny] – jen u odeslané ostré tržby |

Neznámé klíče stránka ignoruje (rozšíření bez změny verze). Nekompatibilní změna = nová verze (`2.`).
Pokladna drží délku URL pod ~1 200 znaků; při přetečení zkrátí názvy položek (s „…“).

## Doklad podle § 16 zákona o ochraně spotřebitele
Datum prodeje, co a za kolik, jméno a příjmení / název, IČO a sídlo prodávajícího. Údaje prodávajícího
se zadávají v Nastavení pokladny (klíče `receipt_seller_name`, `receipt_seller_ico`, `receipt_seller_address`,
adresa stránky `receipt_base_url`, výchozí `https://brunobeee.github.io/uctenka/`).

## Testovací vektor
Údaje ve vektoru jsou smyšlené (IČO `12345678` neprojde kontrolní číslicí – pokladna by ho v Nastavení nepřijala).
Obě strany mají test, že JSON výše → payload → JSON dává totéž (deflate nemusí být bajtově shodný
mezi implementacemi; porovnává se dekódovaný JSON).
