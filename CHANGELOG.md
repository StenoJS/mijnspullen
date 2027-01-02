# Changelog

Alle versies van Mijn Spullen, nieuwste bovenaan. Hoe je de app gebruikt staat in [HANDLEIDING.md](HANDLEIDING.md).

## 1.25.0 — Brickset als tweede bron voor Lego-prijzen (2027-01-02)

- Brickfact weigert sommige servers ("te druk"). Met een gratis Brickset-sleutel haalt de app de adviesprijs dan daar op.
  Instellen: *Meer → Koppelingen → Lego-prijzen (Brickset)*. De app controleert de sleutel meteen.
  De sleutel mag ook als `BRICKSET_KEY` in de stack staan.
- Brickset geeft de Duitse adviesprijs in euro's. Is die er niet (oude sets), dan neemt de app de Amerikaanse prijs één op
  één over als euro. Zonder sleutel verandert er niets. Geen databasewijziging.

## 1.24.0 — totaalbedrag per plek (2027-01-01)

- Open een plek en je ziet wat alles daarin samen waard is, ook wat er in dozen in zit. In de lijst staat het bedrag
  achter het aantal items van elke plek, zodat je plekken kunt vergelijken. Op het startscherm staat het totaal van al je
  spullen. Items zonder prijs tellen niet mee. Geen databasewijziging.

## 1.23.0 — totaalbedrag bij Zoeken (2027-01-01)

- Boven de zoekresultaten staat nu wat de gevonden items samen waard zijn (prijs × aantal), voor alles wat bij de
  filters past. Kies bijvoorbeeld de tag Lego voor je Lego-totaal. Items zonder prijs tellen niet mee. Geen databasewijziging.

## 1.22.0 — adviesprijs bij Lego (2027-01-01)

- **Prijs bij opzoeken.** *Lego-set opzoeken* vult nu ook de Nederlandse adviesprijs in. Een prijs die je zelf invulde
  blijft staan. Is de prijs niet bekend of de bron niet bereikbaar, dan werkt opzoeken gewoon zonder prijs.
- **Meer → Lego-prijzen aanvullen** zet in één keer de adviesprijs bij alle Lego-items die nog geen prijs hebben, en toont
  daarna van welke sets geen prijs bekend is. Lege dozen en items zonder duidelijk setnummer worden overgeslagen.
- Bron is Brickfact (gratis, zonder account), want Brickwatch laat automatisch ophalen niet toe. De link naar Brickwatch
  blijft. Geen databasewijziging.

## 1.21.1 — "van" in een vraag (2027-01-01)

- *Waar staat de Jazz Club van Lego?* vindt het item nu meteen, in plaats van "dit lijkt erop". Handleiding bijgewerkt:
  ook *Waar is…* en *Waar staat…* zoeken eerst in Mijn Spullen. Geen databasewijziging.

## 1.21.0 — wijzigen zonder verbinding (2027-01-01)

- **Wijzigen kan nu ook zonder bereik.** Aantal aanpassen, items bewerken en verplaatsen, tags en staat zetten, nieuwe
  items en containers maken, foto's maken en verwijderen: je ziet het meteen, en de app verstuurt het zodra hij open is en
  er weer verbinding is. Bovenaan staat hoeveel wijzigingen wachten; met *Bekijken* zie je welke.
- **Ook plekken die je nog niet eerder opende** zijn zonder bereik te bekijken. De app bewaart daarvoor op de achtergrond
  een lijst van al je spullen (hooguit één keer per uur, niet met databesparing aan).
- **Samen wijzigen gaat goed.** Paste iemand anders hetzelfde item intussen aan, dan worden de wijzigingen samengevoegd.
  Alleen als jullie precies hetzelfde veld veranderden, vraagt de app welke je houdt.
- **Nooit dubbel.** Raakt alleen het antwoord van de server onderweg kwijt, dan telt de wijziging toch maar één keer.
- Alleen met verbinding: zoeken, meerdere items tegelijk, een deel verplaatsen, NFC, foto's verwijderen of als hoofdfoto
  kiezen, en een volle doos verwijderen. Database: één losse hulptabel erbij, bestaande gegevens veranderen niet.

## 1.20.0 — spoelen volgen Spoolman (2027-01-01)

- **Aantal klopt vanzelf.** Het aantal van een filamentspoel volgt bij elke sync Spoolman: 1 zolang er filament op zit, 0
  als de spoel leeg is. Eerder bleef een aantal dat in Mijn Spullen was aangepast staan, waardoor een bijna volle spoel
  op 0 kon blijven (en sinds 1.18.0 verborgen was bij bladeren). De eerste sync na de update zet dat recht.
- Kent Spoolman het gewicht van een spoel niet, dan blijft je eigen aantal staan. Naam en plek die je zelf aanpast blijven
  zoals voorheen. Er gaat nog steeds niets terug naar Spoolman. Geen databasewijziging.

## 1.19.0 — "Waar ligt…?" vragen aan Home Assistant (2027-01-01)

- **Vraag het aan Assist, ook met je stem.** "Waar liggen de AA-batterijen?" geeft als antwoord bijvoorbeeld *AA-batterijen
  (12 stuks) liggen in Keukenla*. Ligt iets op meerdere plekken, is het op of uitgeleend, dan hoor je dat ook.
- Enkelvoud, meervoud, accenten en losse of aan elkaar geschreven woorden maken niet uit. Is er geen precieze treffer, dan
  noemt de app wat erop lijkt.
- De app gebruikt de Home Assistant-koppeling van de fotoherkenning; er is geen extra token nodig. Onder *Meer →
  Koppelingen* zie je of de verbinding er is. Voor scripts is er ook `GET /api/where?q=…`. Geen databasewijziging.

## 1.18.0 — lege items verborgen bij bladeren (2027-01-01)

- **Items met aantal 0 verborgen.** Bij bladeren staan ze niet meer in de lijst, net als lege dozen en ruimtes. Onderaan
  staat hoeveel het er zijn, bijvoorbeeld *2 lege plekken en 5 items op 0 verborgen*, met de knop *Tonen*.
- Zet je een item met − op 0, dan blijft het staan tot je de plek opnieuw opent. Met vegen → *Op 0* verdwijnt het meteen
  (met *Ongedaan maken*). Zoeken, *Heb ik nog niet* en favorieten tonen items met aantal 0 gewoon. Geen databasewijziging.

## 1.17.0 — themakleur kiezen (2026-12-31)

- **Kies je eigen kleur.** Onder *Meer → Themakleur* kies je groen (zoals het was), geel, oranje, roze, paars, blauw of
  grijs. Knoppen, iconen, achtergrond en statusbalk kleuren meteen mee, in de lichte en de donkere weergave.
- De keuze hoort bij je account: je ziet hem op al je toestellen, en andere gebruikers houden hun eigen kleur.
- Database: een extra kolom bij gebruikers (schema 8). Bestaande gegevens veranderen niet.

## 1.16.0 — snel starten bij slecht bereik (2026-12-27)

- **De app opent meteen.** De app zelf start voortaan uit het geheugen van je telefoon, ook als je bereik slecht is. Een
  nieuwe versie wordt op de achtergrond opgehaald.
- **Eerder geopende plekken en items blijven zichtbaar.** Antwoordt de server niet binnen een seconde, dan zie je wat je
  telefoon bewaard heeft, met bovenaan van wanneer dat is. Zodra er verbinding is, wordt het vanzelf bijgewerkt.
  Wijzigen kan alleen met verbinding. Bij uitloggen worden de bewaarde gegevens gewist.
- **Echte kleine plaatjes.** Foto's van internet en foto's die buiten de app om zijn toegevoegd kwamen in lijsten op vol
  formaat binnen (tot 3,4 MB per stuk). Nieuwe krijgen meteen een klein plaatje, bestaande vanzelf zodra iemand de app
  op wifi opent. Foto's met een doorzichtige achtergrond krijgen wit in plaats van zwart.
- **Minder data.** App en lijsten gaan ingepakt over de lijn. Geen databasewijziging.

## 1.15.1 — plaatje zoeken als Wikimedia druk is (2026-12-23)

- De zoekmachine van Wikimedia Commons is soms even te druk. De app probeert het nu een paar keer opnieuw, en zegt het
  erbij als er daardoor minder plaatjes staan. Geen databasewijziging.

## 1.15.0 — plaatje zoeken op internet (2026-12-23)

- **Plaatje zoeken op internet.** Nieuwe knop *Internet* bij Foto's, voor als je niet bij het item bent om een foto te
  maken. De app zoekt meteen op de naam; tik op een plaatje en het staat erbij. Je kunt ook een ander woord typen.
- De plaatjes komen van Wikipedia en Wikimedia Commons. Dat werkt goed voor algemene dingen (hamer, tent, soldeerbout) en
  minder voor merken. Staat het er niet bij, dan opent *Google* dezelfde zoekopdracht. Geen databasewijziging.

## 1.14.0 — ontbrekende items vinden, zoeken zonder accenten (2026-12-23)

- **Heb ik nog niet.** Nieuw filter bij Zoeken: alle items met aantal 0. Combineer het met een tag of zoektekst, dan heb
  je bijvoorbeeld een lijst van de Suske en Wiske-albums die je nog zoekt.
- **Zoeken zonder accenten.** *cafe* vindt ook *Café*, en andersom. Geldt ook bij het kiezen van een plek of tag.
- **Ingelogd blijven.** Zolang je de app gebruikt, blijf je ingelogd. Pas na 30 dagen niet gebruiken log je opnieuw in.
- **Spoelen beschermd bij Dubbelen opruimen.** Gelijke filamentspoelen uit Spoolman worden niet meer als dubbel gezien en
  nooit samengevoegd, ook niet als de doos waar ze in liggen wordt samengevoegd. Geen databasewijziging.

## 1.13.2 — grote controleronde (2026-12-23)

Alleen fouten hersteld, geen nieuwe functies en geen databasewijziging.

- **Alles zichtbaar.** Een plek met meer dan 200 dingen toonde er maar 200, zonder dat te melden (Suske & Wiske heeft
  er 316). Een plek toont nu altijd alles. Zoeken toont de eerste 200 met *200 van 316 getoond* en *Meer tonen*.
- **Nieuw item**: *Uitgeleend aan* en *Op de lijst* gingen bij het toevoegen verloren. Die worden nu bewaard.
- **Lege doos hergebruiken** vroeg om bevestiging met een rode knop *Verwijderen*. Die heet nu *Hergebruiken*.
- **Zoeken**: resultaten van een eerdere letter konden de nieuwste overschrijven, en snel wegtikken na typen gaf een
  verkeerd adres. Een `_` of `%` in een naam (USB_C) is nu ook te vinden.
- **Bijwerken na slaapstand**: was de verbinding even weg, dan haalt de app gemiste wijzigingen nu vanzelf op.
- **NFC**: sluit je *NFC-tag koppelen* met de terugknop, dan wordt een tag die je daarna aantikt niet meer beschreven.
  Terugzetten uit de prullenbak koppelt een tag die intussen ergens anders bij hoort niet dubbel.
- **Bestand kiezen annuleren** in een importvenster sluit dat venster niet meer.
- **Foto van een open doos**: gaat opslaan halverwege mis, dan gaat het verder waar het bleef, zonder dubbele items.
- **Locatie kiezen** bij een item toont alleen nog plekken, geen losse items (daarin raakte iets onvindbaar).
- **Meldingen**: is Home Assistant even weg, dan wordt een houdbaarheids- of uitleenmelding later opnieuw geprobeerd.
- **CSV**: de staat (Nieuw in doos enz.) komt bij importeren weer mee. Aantallen als 0,1 + 0,2 blijven 0,3.
- **Server**: een onmogelijk adres kon de app laten herstarten, ook zonder in te loggen. Hersteld. De inloglimiet is
  niet meer te omzeilen met een verzonnen IP-adres. Een te groot bestand geeft een duidelijke melding. Een afgebroken
  volledige back-up laat geen tijdelijke kopie meer achter; oude resten worden bij het starten opgeruimd.
- Een foutpagina tijdens een update wordt niet meer als app bewaard. Uitleg bij Spoolman en README bijgewerkt.

## 1.13.1 — Lego opnieuw opzoeken overschrijft (2026-12-22)

- **Typefout herstellen.** Zoek je bij een item opnieuw een Lego-setnummer op, dan worden naam, omschrijving en foto
  vervangen door die van de nieuwe set. Eerder bleven een bestaande omschrijving en foto staan en moest je die eerst
  zelf weghalen.
- De hoofdfoto wordt vervangen, andere foto's blijven staan. Dat gebeurt pas bij *Opslaan*: tot dan is de oude foto
  grijs en staat de nieuwe ernaast. Tik op het kruisje bij de nieuwe foto om de oude te houden. Lukt het ophalen van
  de foto niet, dan blijft de oude staan.
- *Lego-sets aanvullen* (Meer) laat eigen omschrijvingen en foto's zoals voorheen met rust. Geen databasewijziging.

## 1.13.0 — hetzelfde item op meerdere plekken (2026-12-18)

- **Ook op andere plekken.** Ligt een item met dezelfde naam ook ergens anders (bijvoorbeeld na *Deel verplaatsen*:
  1 hoofdlamp in de camper, 1 in de schuur), dan staat onder *Locatie* bij het item waar de andere liggen, met het
  aantal per plek en het totaal. Tik op een plek om dat item te openen. Rondt de 1.1-wens "één item op meerdere
  plekken met aantal per plek" af zonder databasewijziging: elke plek blijft een eigen item met eigen aantal.

## 1.12.0 — hoofdfoto kiezen met een sterretje (2026-12-12)

- **Hoofdfoto.** Bij een item of container met meer dan één foto staat linksboven op elke foto een sterretje. Tik
  erop en die foto wordt de hoofdfoto: hij komt vooraan te staan en is de thumbnail in lijsten, zoeken en bij dozen.
  De hoofdfoto heeft een gele ster. Zonder keuze blijft de eerste foto de hoofdfoto, zoals voorheen.
- Een nieuwe foto komt achteraan, dus je keuze blijft staan. Werkt ook voor spoelplaatjes en kamerfoto's: ster je een
  eigen foto, dan schuift het spoelplaatje naar achteren (en blijft de sync het gewoon bijwerken).
  Geen databasewijziging: de volgorde van de foto's bepaalt de hoofdfoto.

## 1.11.0 — gearchiveerde spoelen verdwijnen uit Mijn Spullen (2026-12-11)

- **Op is weg.** Archiveer je een spoel in Spoolman, dan zet de volgende sync het filament-item in de prullenbak. Eerder
  bleef het met aantal 0 op de laatste plek staan (vaak een AMS-slot). Uit de prullenbak kun je het 30 dagen
  terughalen. Zet je de spoel in Spoolman weer actief, dan maakt de sync hem opnieuw aan.
- Een lege spoel die nog niet gearchiveerd is, blijft zoals voorheen met aantal 0 staan. Een item dat je zelf tot
  doos hebt gemaakt wordt nooit verwijderd. Het syncresultaat en de activiteit tonen hoeveel spoelen weg zijn.
  Geen databasewijziging.

## 1.10.0 — filament krijgt een plaatje in de eigen kleur (2026-12-11)

- **Spoelplaatjes.** De Spoolman-sync maakt voor elk filament-item zonder foto een plaatje van een spoel in de kleur
  uit Spoolman. Meerkleurig filament (zoals Silk Multi color) krijgt alle kleuren, glanzend (*Silk*) glimt meer en
  *Matte* is mat. Hoe vol de spoel getekend is volgt het resterende gewicht in kwarten: vol, ¾, ½, ¼ of leeg. Donker
  filament staat op een lichte spoel, zodat het zichtbaar blijft.
- **Bijwerken.** Verandert de kleur of zakt het gewicht een kwart, dan vervangt de volgende sync het plaatje door een
  nieuw. Alleen een plaatje dat de sync zelf maakte wordt vervangen: een eigen foto wordt nooit aangeraakt en een
  item met een eigen foto krijgt geen plaatje. Haal je het plaatje zelf weg, dan komt het niet terug.
- Bestaande filament-items krijgen hun plaatje bij de eerste sync na de update. De omschrijving toont bij meerkleurig
  filament nu alle kleuren. Geen databasewijziging.

## 1.9.0 — lege dozen en ruimtes verborgen bij bladeren (2026-12-11)

- **Lege plekken uit beeld.** Dozen en ruimtes waar geen enkel item in staat (ook niet in dozen daarin) staan niet meer
  in de lijst als je bladert. Onderaan zie je hoeveel er verborgen zijn, met een knop *Tonen*. Bij Zoeken, bij het
  kiezen van een plek om te verplaatsen en bij lege dozen hergebruiken blijven ze gewoon zichtbaar. Een item met aantal
  0 telt als inhoud.

## 1.8.1 — zoekopdracht blijft staan, staat slaat direct op (2026-12-10)

- Bugfix: **terug naar je zoekopdracht.** Open je een item vanuit Zoeken (of het zoekveld op het startscherm), dan
  brengen de terugpijl, *Opslaan* en *Verwijderen* je terug naar dezelfde zoekopdracht, met zoektekst, tag- en
  staat-filters en scrollpositie. Eerder ging je naar de plek van het item en was je zoekopdracht weg. De tab
  *Zoeken* opent ook je laatste zoekopdracht weer; nog een keer tikken geeft een lege.
- Bugfix: **staat slaat direct op.** *Nieuw in doos* (en de andere staten) aan- of uitzetten bij een bestaand item
  wordt meteen opgeslagen, net als tags. Je hoeft niet meer op *Opslaan* te drukken.

 — rustiger filters bij Zoeken (2026-12-07)

- **Filters wijken bij typen.** Zodra je iets in het zoekveld typt, klappen de filters in tot één smalle regel met
  alleen de gekozen filters (die blijven actief) en een knop *Filters (n)* om alles weer te tonen. Lege zoekbalk: alles
  is weer zichtbaar.
- **Netter overzicht.** De filters staan in drie rijen (*Filter*, *Tags*, *Staat*) van één regel die opzij scrollt, in
  plaats van vijf regels door elkaar. Gekozen filters staan vooraan en hebben een ×. *Alle tags…* staat direct na de
  gekozen tags. Op een breed scherm lopen de rijen gewoon door naar de volgende regel.

## 1.7.1 — Brickwatch als klein Lego-icoon (2026-12-07)

- **Klein icoon in plaats van knop.** De link naar Brickwatch is nu een klein Lego-hoofdje achter het naamveld. Tik
  erop en Brickwatch opent met die set. Is er geen link, dan neemt het naamveld de volle breedte.
- Bugfix: **één link per item.** *10356 Star Trek … NCC-1701* kreeg twee knoppen, omdat het typenummer van de
  Enterprise ook als setnummer werd gezien. Nu telt een nummer met een streepje ervoor (*NCC-1701*) niet mee en komt er
  hooguit één link: het nummer vooraan in de naam, anders het eerste nummer van 5 of meer cijfers.

## 1.7.0 — filament uit Spoolman (2026-12-05)

- **Spoolman-sync.** Onder *Meer → Koppelingen → Spoolman (filament)* vul je het adres van Spoolman in
  (`http://spoolman:8000`). Elke spoel wordt dan een item, bijvoorbeeld *Bambu Lab PLA Matte Charcoal*, met de tag
  *Filament* en het materiaal (PLA, PETG, TPU…) als subtag. De omschrijving toont het resterende gewicht, materiaal,
  dikte, kleur en het Spoolman-nummer; het commentaar uit Spoolman komt in de notities, de prijs gaat mee.
- **Plekken.** De locatie uit Spoolman bepaalt waar het item komt: een container met precies die naam, of hetzelfde
  doosnummer (*Doos 119*). Anders komt het in een doos met de naam van die locatie onder de plek *Filament* (wordt
  aangemaakt; je kunt een andere plek kiezen). Met *Plekken koppelen* zet je zelf om, bijv.
  `Kalax links = Kalax (4L) boekenkast`.
- **Opnieuw syncen** (knop *Nu syncen*, of elk uur automatisch als je dat aanzet) werkt bij in plaats van dubbel aan
  te maken. Alleen wat in Spoolman veranderde wordt overgenomen: een eigen naam of een zelf verplaatst item blijft
  staan. Is een spoel leeg of gearchiveerd, dan wordt het aantal 0. Er wordt nooit iets verwijderd: een spoel die uit
  Spoolman verdwijnt of die je in Mijn Spullen verwijdert, blijft zoals hij is. Elke toevoeging of verplaatsing komt in
  de activiteit. Nieuwe tabel `spoolman_links` (additief), verder geen databasewijziging.

## 1.6.0 — Brickwatch-link bij Lego (2026-12-05)

- **Brickwatch.** Heeft een item de tag *Lego* (of een subtag zoals *Modular*, *Treinen* of *Harry Potter*) en staat er
  een setnummer in de naam (bijvoorbeeld `10297 Boutique Hotel`), dan staat onder de naam een knop *Brickwatch 10297*.
  Die opent https://brickwat.ch/10297 met prijzen en waarde van de set. Meerdere nummers in de naam geven meerdere
  knoppen (hooguit 3). Geen databasewijziging.

## 1.5.0 — veeg naar rechts om te verplaatsen (2026-12-01)

- **Snel verplaatsen.** Veeg een rij in de lijst naar rechts: er verschijnt een blauwe knop *Verplaatsen*. Tik erop,
  kies een plek en het item (of de doos met alles erin) gaat erheen. In de melding staat waar het nu ligt, met
  *Ongedaan maken*. Naar links vegen werkt zoals altijd (*Op 0* en *Verwijderen*).
- **Meer dan één?** Heb je er bijvoorbeeld 3, dan vraagt de app na het kiezen van de plek of je *Alle 3* meeneemt of
  *Een deel…*. Een deel opent *Deel verplaatsen* met de gekozen plek al ingevuld.
- Bugfix: na **−**/**+** in de lijst gaf *Deel verplaatsen* (en nu ook verplaatsen) onterecht een conflictmelding,
  omdat de lijst de nieuwe versie van het item niet overnam. Geen databasewijziging.

## 1.4.1 — geen onterecht conflict na een foto (2026-11-29)

- **Foto toevoegen en daarna Opslaan gaf "Conflict: Jeroen heeft dit item zojuist gewijzigd"**, terwijl je dat zelf was.
  Een foto erbij of eraf slaat meteen op en verhoogde de versie op de server, maar het bewerkscherm wist dat niet. Nu geeft
  de server de nieuwe versie terug en neemt het scherm die over (net als bij tags). Geldt ook voor de productfoto bij
  barcode- of Lego-opzoeken. Heeft iemand anders tussendoor echt iets gewijzigd, dan krijg je de conflictmelding nog wel.

## 1.4.0 — lege dozen hergebruiken (2026-11-29)

- **Lege dozen eerst.** Bij een nieuwe container (en bij *Foto van een open doos*) zie je naast de vrije nummers ook de
  genummerde dozen die leeg zijn, met hun foto. Dozen op een plek met *opgevouwen* of *lege dozen* in de naam staan
  vooraan. Tik op zo'n doos om hem te hergebruiken in plaats van een nieuw nummer te nemen: hij verhuist naar de plek
  waar je nu bent en nummer, foto en label blijven kloppen. Bij *Foto van een open doos* komt de inhoud in die doos.
- **Labels van een selectie printen.** In selectiemodus staat een knop *Labels*: je krijgt het printscherm met alleen
  de labels van wat je geselecteerd hebt.
- Typ je een nummer van een doos die al bestaat maar leeg is, dan kun je hem meteen hergebruiken.
- Een doos telt als leeg als er niets meer in zit (ook geen andere container). Geen databasewijziging.

## 1.3.1 — "Nieuw" en staat Lege doos (2026-11-29)

- **Badge heet nu "Nieuw"** in plaats van het Engelse "NIB".
- **Staat als vaste tag.** Elke staat staat nu in de lijst als een tag met een eigen kleur en rand, vóór de gewone
  tags. In *Zoeken* staan de staten met een gekleurd bolletje tussen de tags en zijn ze te combineren met gewone tags.
- **Nieuwe staat: Lege doos**, voor een doos zonder inhoud. Ook als filter in *Zoeken*.
- **Eenmalig bij deze update:** items met de tag *Lege doos* krijgen de staat *Lege doos*, alleen als hun staat nog leeg
  was. Elk item krijgt een regel in de activiteit. Daarna verdwijnt de tag *Lege doos* (afgesproken met Steno), maar
  alleen als hij nergens anders meer voor nodig is: geen subtags, geen containers en geen items met een andere staat.

## 1.3.0 — staat van een item (2026-11-29)

- **Staat: nieuw in doos, geopend, gebouwd of los.** Elk item kan nu een vaste staat hebben: *Nieuw in doos*,
  *Geopend*, *Gebouwd* of *Los/incompleet* (leeg = onbekend). Een item heeft altijd hooguit één staat, dus geen
  tegenstrijdige tags. Items die nieuw in doos zijn tonen in de lijst een groen badge **NIB**.
- **Zoeken op staat.** Onder *Zoeken* staan vier nieuwe filters; kies er meer dan één voor alles met één van die staten.
- **Deel verplaatsen houdt rekening met de staat.** Het deel dat je meeneemt krijgt dezelfde staat, maar je kunt die in
  het dialoogvenster meteen aanpassen (2 sealed, 1 geopend: kies *Geopend*). Een deel met een andere staat wordt niet
  opgeteld bij een gelijknamig item met een andere staat op de nieuwe plek.
- **Meerdere tegelijk.** In selectiemodus zet *Staat* de staat voor alle geselecteerde items in één keer.
- De CSV-export heeft een kolom *staat*. Bij samenvoegen van dubbelen gaat een bekende staat mee als het andere item
  er geen had.
- Bestaande items houden alles wat ze hadden; hun staat is leeg tot je hem invult (database-schema 6, alleen een kolom erbij).
- Bugfix: onder *Tags* stond een losse "0" als er nog helemaal geen tags bestonden.

## 1.2.1 — pad leesbaar, selectiebalk (2026-11-29)

- **De doos staat altijd in beeld.** In zoekresultaten werd het locatiepad aan het eind afgekapt (*Opslagruimte › Doos…*),
  zodat juist het doosnummer wegviel. Nu wordt het begin ingekort en blijft de directe plek heel en vet zichtbaar:
  *Opslagr… › **Doos 126***. Zo zie je ook bij gelijknamige items op 2 plekken meteen welke waar ligt.
- **Onderste item aanvinkbaar.** In selectiemodus lag de selectiebalk over het onderste item. De lijst krijgt nu
  onderaan precies zoveel extra ruimte als de balk hoog is, zodat je er ook het laatste item mee kunt aanvinken.

## 1.2.0 — deel van een item verplaatsen (2026-11-29)

- **Deel verplaatsen.** Heb je 2 van iets en neem je er 1 mee, open dan het item en tik *Deel verplaatsen*. Kies
  hoeveel en waarheen: hier gaat het aantal omlaag (2 → 1) en op de nieuwe plek komt hetzelfde item (naam, foto's,
  tags, omschrijving) met het aantal dat je meenam. Ligt daar al een item met dezelfde naam, dan gaat het aantal daar
  omhoog. De knop staat alleen bij items met een aantal hoger dan 1. De activiteit toont wat er van waar naar waar ging.
  Dit is de eenvoudige versie van "één item op meerdere plekken"; bij zoeken zie je beide plekken al samen met het totaal.

## 1.1.0 — vrije doosnummers (2026-11-29)

- **Welke doosnummers zijn nog vrij?** Maak je een nieuwe container (of een doos via *Foto van een open doos*), dan
  zie je onder de naam welke nummers in gebruik zijn en welke gaten er in de reeks zitten, bijvoorbeeld *Vrij: 104,
  107, 111–113*. Tik op een nummer om *Doos 104* in te vullen, of op *Doos 115 (volgende)*. Typ je een nummer dat al
  bestaat, dan krijg je een waarschuwing, en nummers die twee keer gebruikt worden staan eronder. Een doos in de
  prullenbak telt niet mee.
- **Doos-labels met groot nummer.** Een label voor een doos met een nummer (*Doos 104*) toont nu het nummer groot,
  zodat je het van een afstand leest, met de QR-code klein in de hoek. Andere labels blijven zoals ze waren. Wil je
  ook NFC, plak dan een NFC-tag achter het label en koppel hem aan de doos.
- **Bugfix: aantal items in een doos.** Een doos telde de verschillende items, niet hoeveel het er samen zijn. Doos 222
  met 2x *Up!* toonde 12 items, nu 13. Een container in de doos telt als 1.

## 1.0.0 — eerste release (2026-11-29)

Na een week testen met de echte spullen is dit de eerste echte release. Alles uit 0.10.0 en 0.10.1 zit erin.

- **Zoeken op meerdere tags.** Onder *Zoeken* kies je nu meer dan één tag: tik een tagchip aan en daarna een tweede
  (*+ Zolder*), of vink er meerdere aan via *Alle tags…*. Standaard zie je de items die **alle** gekozen tags hebben,
  bijvoorbeeld *Kerst* én *Zolder*. Tik op *Alle tags samen* om te wisselen naar *Eén van deze tags* (alles met Kerst
  óf Zolder). Een subtag telt mee voor zijn hoofdtag, en elke gekozen tag haal je weg met ×. De link
  `#/search?tag=3,5` werkt ook, dus een zoekopdracht kun je als bladwijzer bewaren.

## 0.10.1 — kleine wensen uit de testweek (2026-11-23)

- **Terug = weer op dezelfde plek.** Ga je terug naar de vorige pagina (Android-terugknop, browser-terug of de
  terugpijl bovenin), dan sta je weer waar je was, bijvoorbeeld halverwege een lange lijst of zoekresultaten. Ook na
  opslaan of verwijderen van een item kom je terug op je plek in de container. Een nieuwe pagina begint gewoon bovenaan.
- Live-updates en acties in een lijst (veeg *Op 0*, favorieten, selecteren) springen niet meer naar boven.
- **Zelfde naam, meerdere dozen.** Bij zoeken (ook live zoeken op het startscherm) komen items met dezelfde naam bij
  elkaar onder een kopje met het totaal, bijvoorbeeld *Jazz Club · 3 in totaal op 2 plekken*. Elke rij toont nog
  zijn eigen doos en aantal. Eén item met meerdere plekken komt in 1.1.
- "Onderdelen" heet nu overal **items** (bij containers, verwijderen, prullenbak en dubbelen). Alleen bij Lego-sets
  blijft het "onderdelen", omdat het daar om steentjes gaat.

## 0.10.0 — release candidate voor 1.0 (2026-11-23)

Geen nieuwe functies: deze versie gaat over zekerheid. Als er een week lang geen bugs opduiken, wordt dit 1.0.

**Herstel getest**
- Een echte back-up van de live database (458 spullen, 19 tags, 384 foto's, 4 dingen in de prullenbak) is teruggezet in
  een losse testcontainer zonder netwerk. Alles kwam terug: integriteitscontrole "ok", dezelfde aantallen en alle 384
  foto's laadden. De live gegevens zijn daarbij alleen gelezen.
- Nieuwe automatische test die een los `.db`-bestand én de volledige `.tar` terugzet in een verse map, een nieuwe server
  start en controleert of inloggen, spullen, tags, NFC-koppelingen, foto's, avatars en de prullenbak het nog doen.
- `node server/check-backup.js <bestand.db>` controleert een back-up vóór het terugzetten (alleen-lezen). Het
  stappenplan voor terugzetten staat in de README onder *Back-up terugzetten*.

**Beveiliging**
- Foto's, thumbnails en avatars worden op hun inhoud gecontroleerd (echte JPEG, PNG of WebP), niet alleen op het
  opgegeven type. Ook foto's uit een Find my stuff-back-up, Open Food Facts en Rebrickable. Een nepfoto wordt geweigerd
  of overgeslagen.
- Inloggen: naast de grens per gebruikersnaam nu ook een grens per IP-adres (30 mislukte pogingen per 15 minuten),
  en de responstijd verraadt niet meer of een gebruikersnaam bestaat.
- De eerste installatie kan niet meer door twee gelijktijdige verzoeken twee beheerders opleveren.
- Live-updates (SSE) stoppen vanzelf als iemand uitlogt, geblokkeerd wordt of een nieuw wachtwoord krijgt.
- Wachtwoorden mogen maximaal 256 tekens zijn; een kapot adres geeft een nette 400 in plaats van een interne fout.

**Tests**
- Van 13 naar 26 tests: tags (direct opslaan, vervangen, leegmaken, subtags, kringen, bulk), veegacties (Op 0,
  ongedaan maken, verwijderen en terugzetten met inhoud, tags en foto's), rechten per rol, CSRF, API-tokens, rate limit,
  en de Find my stuff-import met lastige gevallen (getallen en strings als id, kringverwijzingen, ontbrekende ouders,
  nepfoto's, doelcontainer).

**Opgeruimd**
- README bijgewerkt en ingekort; geschiedenis staat nu in dit bestand, gebruik in [HANDLEIDING.md](HANDLEIDING.md).

## 0.8.0 – 0.9.3

- **Dozenlijst importeren** (*Meer → Dozenlijst importeren*): een .ods- of .csv-sheet met per regel een doosnummer en in
  de cellen ernaast de inhoud. Bestaande dozen ("Box 101", "Doos 101") en spullen worden herkend (Lego op setnummer, de
  rest op naam), dus alleen wat ontbreekt staat aangevinkt; wat al op een andere plek staat wordt gemeld maar niet
  aangevinkt. Lego-setnummers krijgen naam, thema, tag en foto. Er wordt vooraf een back-up gemaakt.
- Dozen heten consequent **"Doos 101"** (0.8.1): bestaande "101" en "Box 101" worden eenmalig hernoemd en dubbele
  dozen met hetzelfde nummer op dezelfde plek samengevoegd (back-up vooraf).
- 0.8.2: **ster** in de bovenbalk toont alleen favorieten (in de huidige plek en alles eronder); bij bewerken staat
  **Opslaan** ook rechtsboven; Omschrijving staat direct onder Naam; "Boodschappen" heet nu **Lijst**; de tegels op
  het startscherm passen op een smalle telefoon.
- 0.8.3: **avatar** per gebruiker: een gekleurd rondje met je eerste letter, of een eigen foto (*Meer → tik op je
  rondje*). Zichtbaar bij Gebruikers en in de activiteit.
- 0.8.4: lange namen lopen door op een tweede regel in plaats van af te kappen; in een doos of kamer staat de titel
  onder de knoppen in de bovenbalk.
- 0.8.5: avatars in de activiteit kloppen weer voor elke regel; lange geplakte teksten worden afgebroken en in de
  activiteit ingekort.
- 0.8.6: **live zoeken** op het startscherm (resultaten verschijnen tijdens het typen); bij "Kies een locatie" is de
  boom ingeklapt met een **+** per plek (de weg naar de huidige plek staat open) en kun je bovenin op naam filteren.
- 0.8.7: **lang indrukken** op een ding of doos zet selecteren aan met dat ding al aangevinkt (naast het vinkjes-icoon).
- 0.8.8: vink je het laatste geselecteerde ding uit, dan gaat selecteren vanzelf weer uit.
- 0.9.0: **onderhoud na code review**: id's van spullen en foto's worden nooit hergebruikt (een oud QR-label of NFC-tag wijst niet meer naar iets nieuws, geen verkeerde foto uit de cache; vóór de omzetting wordt automatisch een back-up gemaakt), houdbaarheid rekent met de lokale datum, losse back-ups (imports, samenvoegen) drukken de dagelijkse niet meer weg, de volledige back-up bevat ook foto's uit de prullenbak, een mislukte barcode-opzoeking wordt niet meer onthouden, en een paar ongeldige verzoeken geven een nette melding in plaats van "Interne fout".
- 0.9.1: tags met een lichte kleur (geel, lichtblauw…) krijgen donkere tekst, zodat ze leesbaar zijn.
- 0.9.3: in de lijst kun je een ding naar links vegen voor twee snelle knoppen: **Op 0** (aantal op nul, bijvoorbeeld als iets op is) en **Verwijderen** (naar de prullenbak). Beide met "Ongedaan maken" in de melding; een doos met inhoud vraagt eerst om bevestiging.
- 0.9.2: tags kiezen is overzichtelijk: alleen gekozen tags staan bij een item, met een paar slimme suggesties (wat er op dezelfde plek vaak op zit) en een doorzoekbare kiezer waarin subtags onder hun hoofdtag ingeklapt staan en de meest gebruikte bovenaan. Ook het tagfilter bij Zoeken en de bulk-tagknop gebruiken die kiezer.

## 0.7

- **Lego-sets op nummer**: typ een setnummer als naam (bijv. `31077` of `Lego 60050`) en tik "Lego-set opzoeken": naam,
  omschrijving (thema, jaar, aantal onderdelen), de tag Lego en een foto worden ingevuld. *Meer → Lego-sets aanvullen* doet
  dit in één keer voor alle bestaande spullen met alleen een nummer als naam. Bron: de gratis database-download van
  [Rebrickable](https://rebrickable.com) (geen account nodig), maandelijks ververst in `/data/lego`.

## 0.6

- **Doos met inhoud fotograferen** (*Toevoegen → Foto van een open doos of la (AI)*): de AI stelt een naam voor de
  doos en een lijst met alles wat erin zit voor. Vink af wat niet klopt, pas namen/aantallen aan en sla op: de
  container (met de foto) en de items worden in één keer aangemaakt. Vanuit een container kun je ook kiezen om de
  spullen direct daarin te zetten.
- Fotoherkenning probeert het bij drukte bij Google zelf opnieuw en kan uitwijken naar een tweede AI-taak (0.5.1).

## 0.5

- **Fotoherkenning (AI)**: *Toevoegen → Foto maken, AI vult in*, of de AI-knop bij de foto's van een item. De app stuurt
  de foto naar Home Assistant (`image/upload`), laat `ai_task.generate_data` (standaard `ai_task.google_ai_task`) een
  naam, omschrijving, tags en aantal voorstellen, en ruimt de foto in HA daarna op. Instellen: *Meer → Koppelingen →
  Fotoherkenning*: plak een langlevend HA-token (wordt alleen op de server bewaard). HA wordt bereikt via de host van
  `HA_WEBHOOK_URL` of `HA_URL`; `HA_TOKEN` en `HA_AI_ENTITY` mogen ook als omgevingsvariabele.

## 0.4

- **Prullenbak met ongedaan maken**: verwijderen zet een item (met inhoud, tags en foto's) 30 dagen in *Meer → Prullenbak*
  (`TRASH_DAYS`). Direct na verwijderen staat er "Ongedaan maken" in de melding. Terugzetten gebeurt op de oude plek.
- **Meerdere tegelijk selecteren** (knop met vinkjes in een container of bij zoeken): verplaatsen, tag geven,
  op de boodschappenlijst zetten of verwijderen in één keer.
- **Uitlenen**: bij een item "Uitgeleend aan" + terugbrengdatum. Badge "Bij …" in lijsten, filter *Uitgeleend*,
  teller op het startscherm, en een Home Assistant-melding (`lend_overdue`) als de datum verstreken is.
- **Boodschappenlijst** (*Meer → Lijst* of de tegel op het startscherm): alles wat bijna op is plus wat je
  zelf op de lijst zet. "Gekocht" hoogt het aantal op. Delen/kopiëren, of naar Home Assistant sturen (event `shopping`).
- **Dubbelen opruimen** (0.4.1, *Meer → Dubbelen opruimen*): vindt spullen met dezelfde naam op dezelfde plek (en items
  met dezelfde barcode). Kies welke blijft; tags, foto's en lege velden komen mee, containers worden inclusief inhoud
  samengevoegd en de lege kopie gaat naar de prullenbak. Beheerder: "Alles samenvoegen" (met back-up vooraf).
- **Serie-scannen** (bij *Toevoegen → Scannen in serie*): camera blijft open, elke scan in deze container doet +1 bij
  een bekend product of maakt een nieuw item aan (met naam en foto uit Open Food Facts).

## 0.3

- **Find my stuff-back-up importeren** (*Meer → Find my stuff importeren*, beheerder): upload het `.bckp`-bestand
  (zip met `backup.txt` + foto's), bekijk het overzicht en importeer. Containers, items, tags (kleur benaderd),
  barcodes, prijzen (centen → euro), houdbaarheid, aankoopdatum (in notities) en alle foto's komen mee.
  Thumbnails worden daarna in de browser gemaakt. Zet in NPM `client_max_body_size 200m;` voor grote back-ups.

## 0.2

- **NFC-tags** (Chrome op Android, Web NFC): koppel een tag aan een item of container. De app zet de link op de tag, dus
  tag aantikken opent het juiste item ook als de app dicht is. Alleen-lezen tags werken via de scanknop (serienummer).
- **QR-labels printen** voor een container en alles eronder (klein/middel/groot, optioneel ook items). Scannen opent de plek.
- **Betere scanner**: hoge resolutie, continu scherpstellen, lamp en zoom (als de telefoon dat kan), controle op het
  EAN-controlegetal en twee gelijke lezingen voor streepjescodes (minder misreads), trilt bij succes.
- **Product opzoeken** bij een EAN: naam, omschrijving en productfoto uit Open Food Facts / Open Products Facts.
- **Foto's**: aparte knoppen voor camera en galerij.
- **CSV-import** met proefrun (eigen export, of andere CSV met kolommen naam, locatie "A > B", aantal, …).
- **Automatische back-ups**: elke nacht een kopie van de database in `/data/backups` (laatste 14), plus downloads
  (los bestand of volledige `.tar` met foto's) onder *Meer → Back-ups*.
- **Home Assistant**: webhook-meldingen bij "bijna op" en bij houdbaarheid (dagelijks), en `GET /api/summary` voor sensoren.
- **API-tokens** (`Authorization: Bearer ms_…`) voor HA, scripts of een latere native app.

## 0.1.0-alpha.1 — eerste versie

- Inloggen met gebruikersaccounts (eerste account = beheerder; beheerder voegt anderen toe, blokkeert, reset wachtwoorden)
- Eén gedeelde inventaris voor iedereen, **live bijgewerkt** bij wijzigingen van anderen (SSE)
- Onbeperkt geneste containers (huis → kamer → kast → doos) met items erin
- Items: naam, aantal (+/− direct in de lijst), "bijna op"-drempel, prijs, houdbaar tot, barcode/QR, omschrijving, notities, favoriet
- Tags met hiërarchie en kleur; filteren op een tag neemt subtags mee
- Zoeken (woorden in naam/omschrijving/notities/barcode/tag) + filters: bijna op, verloopt binnen 30 dagen, favoriet, tag
- Barcode/QR scannen met de camera (browser `BarcodeDetector`, handmatige invoer als terugval)
- Tot 10 foto's per item, in de browser verkleind (max 1600 px) + thumbnail
- Verplaatsen van items/containers, cascade-verwijderen (met bevestiging)
- Conflictdetectie bij gelijktijdig bewerken (versienummer per item)
- Activiteitenlog, CSV-export, donker thema (volgt systeem)
