# Kandu – implementering

Kandu er en lille datoafstemning. Opretteren foreslår datoer, sender ét link fra sin egen mail,
og deltagerne sætter Kan / Måske / Kan ikke ved hver dato. Opretteren ser svar og status,
påminder dem der mangler, vælger datoen og sender den med et kalenderlink.
Opretteren kan hente Kandu som app og få en push-besked, når alle har svaret, eller når svarfristen
er overskredet.

Ren statisk side (HTML/CSS/vanilla JS, ingen build) + Supabase (database, login og én Edge Function til push).

---

## Filer

```
index.html          Opretter: velkomst + login, Mine afstemninger, Ny afstemning, én afstemning
svar.html           Deltager: vælg navn, svar, se de andres svar   (svar.html?id=<uuid>)
kalender.html       Kalenderlink til mailen, når datoen er valgt   (kalender.html?id=<uuid>)
config.js           Supabase-URL og offentlig nøgle (holdes adskilt fra resten)
favicon.svg
manifest.webmanifest  App-manifest (kun linket fra index.html)
sw.js               Service worker til opretter-appen
icons/              App-ikoner (192, 512, maskable 512, apple-touch-icon 180)
css/kandu.css       Al styling
js/kandu.js         Fælles: Supabase-klient, datoformat, optælling, mailtekster, mail- og kalenderlinks, svar-matrix
js/app.js           Opretterens side
js/svar.js          Deltagerens side
js/kalender.js      Kalendersiden
supabase/kandu.sql  Tabeller, RLS og funktioner. Kør i Supabase SQL Editor.
supabase/kandu-push-setup.sql         Trigger + daglig kørsel af push (pg_net/pg_cron). Kør efter Edge Function er deployet.
supabase/functions/kandu-push/index.ts  Edge Function, der sender push-beskeder
```

Supabase-klienten hentes fra `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2`.
Overskriftsfonten (Bricolage Grotesque) hentes fra Google Fonts.

---

## Opsætning (ca. 15 min)

### 1. Database
1. Åbn det eksisterende Supabase-projekt → **SQL Editor** → **New query**.
2. Indsæt hele `supabase/kandu.sql` → **Run**.
   - Projektet deles med RomSniffer. Kandus tabeller og funktioner har præfikset `kandu_`.
   - Filen kan køres igen senere uden at slette data.

### 2. Login til opretteren
1. Brug email og kode for en eksisterende bruger i projektet.
2. Skal der oprettes en bruger, vælg **Authentication → Users → Add user → Create new user**.
   Skriv email og kode, og sæt flueben i **Auto Confirm User**. Der sendes ingen mails.
3. **Glemt kode?** på Kandus login sender et nulstillingslink via Supabase Auth. En nulstilling
   gælder også de andre apps, hvor kontoen bruges.
4. Tilføj den publicerede adresse med `index.html?recovery=1` under **Authentication → URL Configuration → Redirect URLs**.
   For denne installation er det `https://rasmus0705-star.github.io/kandu/index.html?recovery=1`.
   Supabases standard-mailtjeneste sender kun til medlemmer af projektets organisation. Brug egen SMTP til andre oprettere.

Tjek også, om projektet tillader, at nye brugere opretter sig selv (Authentication → Sign In / Providers,
"Allow new users to sign up"). Står den til, kan fremmede i princippet oprette en konto og lave
deres egne afstemninger. De kan ikke se dine, men slå den fra, hvis intet andet i projektet bruger den.

### 3. config.js
Indsæt projektets offentlige nøgle: **Project Settings → API Keys** →
`sb_publishable_...` (eller den gamle `anon`-nøgle). URL'en er udfyldt med
`https://qmdqzdatlanyhewjwpzc.supabase.co`. Tjek, at det er det rigtige projekt.

Nøglen er offentlig og må gerne ligge i repoet. Al adgang styres af RLS og funktionerne i SQL-filen.
**Brug aldrig secret/service_role-nøglen her.**

### 4. GitHub Pages
1. Nyt repo `kandu`, læg filerne i roden.
2. **Settings → Pages → Deploy from a branch → main / (root)**.
3. Adressen bliver `https://<bruger>.github.io/kandu/`. Har din GitHub-brugerside et eget domæne
   (som romsniffer.dk), ligger den automatisk på `<domæne>/kandu/`.
4. Eget domæne senere: tilføj en `CNAME`-fil med domænet og peg DNS på GitHub Pages.
   Links bygges ud fra den aktuelle adresse, så intet i koden skal ændres.

### 5. Push-beskeder (valgfrit, ca. 15 min)
Uden dette trin er punktet **Beskeder** skjult under Indstillinger.

1. **Kør `supabase/kandu.sql` igen.** Den tilføjer tabellen med enheder, markeringer af sendte beskeder,
   triggere og funktionen `kandu_push_due`. Afstemninger, der findes i forvejen, markeres som allerede
   sendt, så der ikke kommer en bunke gamle beskeder.
2. **Lav VAPID-nøgler** (kræver Node): `npx web-push generate-vapid-keys`
   - *Public Key* → `vapidPublicKey` i `config.js` **og** secret `KANDU_VAPID_PUBLIC_KEY`
   - *Private Key* → secret `KANDU_VAPID_PRIVATE_KEY` (**aldrig** i `config.js` eller repoet)
   - secret `KANDU_VAPID_CONTACT` = `mailto:din@mail.dk`

   Secrets sættes i Supabase under **Edge Functions → Secrets** eller med
   `supabase secrets set KANDU_VAPID_PUBLIC_KEY=… KANDU_VAPID_PRIVATE_KEY=… KANDU_VAPID_CONTACT=mailto:…`
3. **Deploy Edge Function `kandu-push`** med JWT-verificering **slået fra**:
   - CLI: `supabase functions deploy kandu-push --no-verify-jwt --project-ref qmdqzdatlanyhewjwpzc`
   - Eller i dashboardet: **Edge Functions → opret ny funktion via editoren**, navn `kandu-push`,
     indsæt `supabase/functions/kandu-push/index.ts`, deploy, og slå JWT-verificering fra i funktionens indstillinger.
4. **Kør `supabase/kandu-push-setup.sql`.** Den slår `pg_net` og `pg_cron` til og opretter to ting:
   en trigger, der kalder funktionen, når det sidste svar gemmes, og et job, der kalder den hver morgen
   kl. 07.00 UTC (08.00 dansk vintertid). Tjek, at URL'en i `kandu_push_url()` peger på dit projekt.
   Jobbet kan også oprettes i dashboardets Cron-modul (Integrations → Cron → Edge Function `kandu-push`, POST, `0 7 * * *`).
5. **Slå beskeder til på telefonen**
   - iPhone: hent appen først (kræver iOS 16.4 eller nyere), åbn Kandu fra hjemmeskærmen, log ind,
     og vælg **Indstillinger → Slå beskeder til på denne enhed → Tillad**.
   - Android og computer: samme sted, i browseren eller i appen.
   - Tryk **Send prøvebesked** for at tjekke, at det virker.

Laver du nye VAPID-nøgler senere, holder de gamle abonnementer op med at virke. Slå så beskeder fra og til igen på hver enhed.

---

## Sådan virker det

### Datamodel
| Tabel | Indhold |
|---|---|
| `kandu_polls` | titel, sted, beskrivelse, svarfrist, `owner_id` (Supabase-bruger), `final_option_id` (valgt dato) |
| `kandu_options` | datoer: `day`, valgfri `start_time` / `end_time` |
| `kandu_participants` | navn, email (kun synlig for opretteren), kommentar, `answered_at`, `self_added` |
| `kandu_answers` | én række pr. deltager og dato: `yes` / `maybe` / `no` |

### Adgang
- **Opretteren** (logget ind) læser og retter kun sine egne afstemninger direkte i tabellerne (RLS på `owner_id`).
  Oprettelse sker atomisk via `kandu_create_poll`. Oversigten med status-tal kommer fra `kandu_my_polls`.
- **Deltagere** (ikke logget ind) har ingen adgang til tabellerne. De bruger kun tre funktioner, som kræver
  afstemningens id fra linket:
  - `kandu_get_poll(id)` – hele afstemningen. Emails tages kun med, hvis den der spørger ejer afstemningen.
  - `kandu_join(id, navn)` – tilføjer et navn, der ikke står på listen. Findes navnet allerede, bruges det eksisterende.
  - `kandu_answer(id, deltager, svar, kommentar)` – gemmer eller retter et svar.
- Når datoen er valgt, afviser `kandu_join` og `kandu_answer` nye svar. Opretteren kan genåbne.

### Mails
Mails om afstemninger sendes fra opretterens egen mail. Mailknapperne åbner en færdig mail:
- **Åbn i Gmail** kopierer den formaterede mail og åbner en kladde med BCC og emne. Indsæt mailen i skrivefeltet. Linket vises som **Svar på afstemningen** eller **Tilføj til din kalender**. Hvis browseren afviser formateret kopiering, åbnes kladden med en almindelig tekstadresse.
- **Åbn i mailprogram**: `mailto:?bcc=…&subject=…&body=…` (Gmail-appen på telefonen, Outlook, Apple Mail)
- **Kopiér link** kopierer det klikbare link alene. I felter, der kun understøtter almindelig tekst, indsættes den korte webadresse. Under **Mere** kan du også kopiere webadressen, den formaterede mail, teksten eller modtagernes adresser.

Modtagerne står altid i BCC. Mailtekster rettes i `K.mails` i `js/kandu.js`.

| Hvornår | Hvem | Link i mailen |
|---|---|---|
| Invitation | alle med email | `?s=…` |
| Påmindelse | kun dem der mangler | `?s=…` |
| Datoen er valgt | alle med email | `?k=…` |

Kandu afkoder de korte links, før login indlæses. De oprindelige links med `svar.html?id=…` og `kalender.html?id=…` kan stadig bruges.

### Kalender
`kalender.html` viser datoen og tre knapper: Google Kalender, Outlook/Hotmail og en `.ics`-fil
(iPhone, Mac, Outlook på pc). Tider regnes om fra dansk tid til UTC med sommer- og vintertid.
Uden tidspunkt bliver det en heldagsbegivenhed. Uden sluttid sættes varigheden til 2 timer.

### Opdatering
Deltagersiden henter nye svar hvert 20. sekund, opretterens side hvert 30. sekund, og begge henter igen,
når fanen bliver aktiv. Der bruges ikke Realtime.

### App (PWA) – kun for opretteren
- Kun `index.html` linker til `manifest.webmanifest` og registrerer `sw.js`. Deltagersiderne (`svar.html`,
  `kalender.html`) har intet manifest, så browseren tilbyder dem ikke som app. Deltagerne bruger linket i mailen.
- Manifestets app-id er `/kandu/`, så Kandu har sin egen identitet, når andre apps ligger på det samme domæne.
- Knappen **Hent appen** vises kun, når man er logget ind (på Mine afstemninger), og skjules inde i appen.
  - Chrome/Edge (Android og computer): knappen åbner browserens egen installér-dialog, når den er klar.
    Ellers vises en kort vejledning.
  - iPhone/iPad: Safari har ingen installér-dialog, så knappen viser en vejledning ("Del → Føj til hjemmeskærm").
  - Safari på Mac: "Arkiv → Føj til Dock". Firefox: kan ikke installere apps.
- På iPhone deler appen ikke login med Safari, så man logger ind én gang i appen.
- `sw.js` henter altid nyeste version fra nettet og bruger kun den gemte kopi uden forbindelse.
  Kald til Supabase og andre domæner røres ikke. Hæv `VERSION` i `sw.js` ved større ændringer.
- Ikonerne er lavet ud fra logoet. Skift dem ved at erstatte PNG-filerne i `icons/` med samme navne og størrelser.

### Push-beskeder – kun til opretteren
Der sendes **kun** besked i to tilfælde, og hver kun én gang pr. afstemning:

| Besked | Hvornår | Sendes |
|---|---|---|
| **Alle har svaret** | Alle på listen har svaret, og datoen er ikke valgt | Med det samme. Databasen kalder funktionen via en trigger, når det sidste svar gemmes |
| **Svarfristen er overskredet** | Dagen efter svarfristen, hvis nogen mangler | Hver morgen kl. 07.00 UTC (pg_cron) |

- `kandu_push_due()` finder beskeder, der skal sendes, og markerer dem som sendt i samme transaktion
  (`notified_all_at` / `notified_deadline_at` på `kandu_polls`). Den kan kun kaldes med service-nøglen.
- Kommer der en ny deltager på, eller slettes et svar, kan "Alle har svaret" sendes igen.
  Ændres svarfristen, kan fristbeskeden sendes igen.
- Edge Function `kandu-push` kaldes af databasen (trigger `kandu_participants_push` og pg_cron via `kandu_push_kick()`).
  Deltagersiden kalder den også efter et svar, som reserve. Funktionen kan kaldes uden login, men sender kun det,
  databasen siger er klar, så ekstra kald gør ingen skade.
- Triggeren kalder kun funktionen, når svaret er det sidste manglende i en åben afstemning. pg_net sender
  kaldet i baggrunden, efter at svaret er gemt, så deltageren mærker intet.
- Fejlsøgning: `select status_code, content, created from net._http_response order by created desc limit 5;`
  Prøvebeskeden (`{"test": true}`) kræver opretterens login og går kun til opretterens egne enheder.
- Enheder gemmes i `kandu_push_subscriptions` (RLS: hver bruger ser kun sine egne). En enhed, som
  push-tjenesten melder afmeldt (404/410), slettes automatisk.
- Beskeden krypteres med `aes128gcm` (RFC 8291) og signeres med VAPID (RFC 8292) via `npm:web-push-neo@0.1.2`.
  Det er den kodning, Apple, Google og Mozilla bruger.
- Et tryk på beskeden åbner afstemningen i appen (`sw.js`, `notificationclick`).

### Små funktioner
- **Genbrug deltagerliste:** Under Ny afstemning → Deltagere vælger man en tidligere afstemning og henter
  dens deltagere med emails. Navne, der allerede står på listen, springes over.
- **Kopiér afstemning:** Kopierer titel, sted, beskrivelse og deltagere. Vælg nye datoer og eventuelt en ny svarfrist.
- **Påmind én deltager:** Under **Mangler svar** kan opretteren åbne en mail til den enkelte deltager.
- **Afsendernavn:** Under Indstillinger → Konto. Hvis det er udfyldt, vises navnet på deltagerlinket og i mailteksterne.
- **Ingen af datoerne passer:** Knap på deltagersiden. Den sætter alle datoer til Kan ikke og flytter
  markøren til kommentarfeltet. Opretteren ser "Kan ingen af datoerne" under navnet i svaroversigten.
- **Gmail-konto:** Under Indstillinger. Gemmes på brugeren (`user_metadata.gmail_account`), så den følger med
  på alle enheder. "Åbn i Gmail" bruger så `authuser=<konto>`.

---

## Bevidste valg og begrænsninger
- **Deltagere vælger deres navn.** Alle med linket kan svare for et navn på listen. Det er
  tillidsbaseret som Doodle. Telefonen husker valget, så man kan rette sit svar senere.
- Datoer uden valg tæller som "kan ikke".
- **Gmail-knappen** åbner den konto, der er valgt under Indstillinger. Er der ikke valgt nogen, bruges
  browserens standardkonto. På telefonen er "Åbn i mailprogram" ofte bedst.
- **Push på iPhone** virker kun i appen fra hjemmeskærmen (iOS 16.4+), ikke i Safari.
- Ved rigtig mange modtagere (over ca. 50) kan nogle mailprogrammer ikke tage et så langt link.
  Brug da "Kopiér adresser".
- `.ics` hentes som fil. På iPhone trykker man på filen bagefter. Hvis det driller, kan en lille
  Supabase Edge Function senere servere filen direkte.
- Højst 40 datoer og 200 deltagere pr. afstemning.

## Ideer til senere (ikke bygget)
- At andre selv kan oprette en bruger. Kræver en mailtjeneste til bekræftelsesmails (fx Resend som SMTP).
- Eget domæne via `CNAME`.

---

## Accepttest (gennemført lokalt mod Postgres 16 og headless Chrome, 42/42 OK)
- [ ] Forkert kode giver "Forkert email eller kode."
- [ ] Opret med titel, sted, svarfrist, 4 datoer (én uden tid) og deltagere indsat i blandet format
      (`Bo, bo@x.dk`, `Karin Hansen <karin@x.dk>`, `Ole`, `hanne@x.dk`, flere på én linje adskilt af komma).
- [ ] "Send invitation": Gmail-link med alle emails i BCC og svarlinket i teksten. "Kopiér link" kopierer svarlinket.
- [ ] Deltager på mobil: vælg navn, Kan/Måske/Kan ikke, kommentar, gem. Navnet huskes ved genbesøg, svaret kan rettes.
- [ ] Deltager uden for listen skriver sig på. Et eksisterende navn genbruges.
- [ ] Opretteren ser "x af y har svaret", hvem der mangler, påmindelse kun til de manglende, og datoerne rangeret efter flest kan.
- [ ] Rediger: tilføj/fjern dato, ret navn/email, tilføj deltagere (dubletter springes over), slet svar, fjern deltager.
- [ ] Vælg dato: invitation skjules, deltagere kan ikke længere svare, mail med kalenderlink til alle.
- [ ] `kalender.html`: Google-, Outlook- og .ics-links med korrekt tid (19.00 dansk vintertid = 18.00Z).
- [ ] Genåbn afstemning.
- [ ] En anden bruger ser ikke afstemningen og kan ikke åbne den.
- [ ] Slet afstemning.

App (testet i Chrome med 13 tjek: ingen installérbarhedsfejl på opretter-siden):
- [ ] "Hent appen" vises kun efter login og ikke inde i den installerede app.
- [ ] Chrome/Edge: knappen åbner installér-dialogen. iPhone: vejledningen vises.
- [ ] `svar.html` og `kalender.html` kan ikke installeres og har ingen knap.
- [ ] Uden forbindelse viser appen "Ingen forbindelse" i stedet for en tom side.
- [ ] På en rigtig iPhone: Føj til hjemmeskærm → ikon og navn "Kandu" → appen åbner uden Safari-linjer → log ind.

Push og små funktioner (21 tjek lokalt. Edge Function-koden kørt i Node mod en falsk push-tjeneste, der
tjekker VAPID-signaturen og dekrypterer med referenceimplementeringen `http_ece`):
- [ ] Slå beskeder til → enheden gemmes. Send prøvebesked → beskeden kommer frem.
- [ ] Første svar giver ingen besked. Det sidste svar giver straks "Alle har svaret" med link til afstemningen.
- [ ] Databasens trigger kalder kun funktionen ved det sidste manglende svar (ikke ved rettelser bagefter).
- [ ] Daglig kørsel: "Svarfristen er overskredet … Mangler: Bo, Karin." Et nyt kald sender ikke beskeden igen.
- [ ] En enhed, der svarer 410, slettes. Slå fra → enheden slettes.
- [ ] iPhone i Safari: Indstillinger henviser til appen.
- [ ] Genbrug deltagerliste henter navne og emails uden dubletter.
- [ ] "Ingen af datoerne passer" sætter alle til Kan ikke. Opretteren ser "Kan ingen af datoerne".
- [ ] Valgt Gmail-konto bruges i "Åbn i Gmail" (`authuser=`).
- [ ] **Rigtig telefon:** prøvebesked på iPhone (app) og Android. Det kan ikke testes uden de rigtige push-tjenester.
