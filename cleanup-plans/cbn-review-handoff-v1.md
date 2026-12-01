# CBN: exact historisch opruimvoorstel

## Beslisscope

Dit is uitsluitend voorbereiding en inhoudelijke beoordeling. Er is geen uitvoer- of verwijdertoestemming en er is geen verwijderexecutor gebouwd. Alle CBN-records blijven nu in de database.

Feed: `Canadian Bank Note News`, exact `https://www.cbnco.com/news/`.

## Drie voorgestelde kandidaten

- **Recent News – CBN**
  - ID: `833ce00d828d2e1fd3339846a4fb27cc860c207526d57c0cecfee50acab9530a`
  - URL: `https://www.cbnco.com/news/`
  - Reden: Overzichtspagina die de afzonderlijk behouden persberichten samenvat; geen apart nieuwsbericht.

- **Meet The Team – CBN**
  - ID: `d0f7f2abf04f0d1ed71f64f7845446b0f46f5ce69879597315669f2ffe8438b2`
  - URL: `https://www.cbnco.com/meet-the-team/`
  - Reden: Algemene team-/biografiepagina; geen afzonderlijk nieuwsbericht.

- **CBN – We solve problems that our customers care about**
  - ID: `d926926727f604a14e132b5b8e544590720039ac84ff3c1d13c52e3c4dd80ba4`
  - URL: `https://www.cbnco.com/#media-center`
  - Reden: Homepage met media-center-anker; algemene navigatie-/bedrijfspresentatie, geen afzonderlijk nieuwsbericht.

## Twaalf behouden items

Behouden betekent relevant of onvoldoende bewezen ruis; het is geen verklaring dat ieder item een nieuwsbericht is. De huidige regels voor nieuwe artikelen zijn geen zelfstandige verwijdergrond voor historie.

- **Border Security – CBN** — Inhoudelijke oplossingen voor grensbeheer, identiteitscontrole en paspoorten.

- **Currency – CBN** — Inhoud over bankbiljetten, beveiligingskenmerken en bescherming tegen vervalsing.

- **Lottery & Gaming – CBN** — Product-/oplossingsinhoud; buiten dit kleine navigatievoorstel, niet als ruis bewezen.

- **Charitable Gaming – CBN** — Product-/oplossingsinhoud; onzekerheid wordt behouden, niet automatisch verwijderd.

- **Excise Control – CBN** — Inhoud over accijnscontrole, traceerbaarheid en fraudebestrijding.

- **BLAST Gaming – CBN** — Productinformatie; geen generieke gok-/promotieblokkade toegepast.

- **Canadian Bank Note Company, Limited | LinkedIn** — Bedrijfspagina bevat inhoudelijke identiteitsinformatie; conservatief behouden.

- **Partnerships – CBN** — Concrete samenwerking CBN/De La Rue rond Britse ePassport-productie; inhoudelijk relevant ondanks afwijzing voor nieuwe nieuwsophaling.

- **Civil Identification – CBN** — Inhoud over identiteitsdocumenten, registraties en veilige identificatie.

- **Driver & Vehicle – CBN** — Inhoud over rijbewijzen, voertuigregistratie en biometrische verificatie.

- **CBN wins 2026 ICMA Élan Award of Excellence for the new South Carolina under 21 Identification Card** — Echt PDF-persbericht over een identificatiekaart.

- **Canadian Bank Note Company Limited and De La Rue Form Strategic Partnership to Bring British Passport Manufacturing Back to the UK** — Echt PDF-persbericht over Britse paspoortproductie.

## Controlebewijs

- Vast snapshot: `cbn-historical-snapshot-v1.json` (15 unieke records).

- Alle 15 IDs en inhoudsfingerprints zijn opnieuw via een expliciet READ ONLY-databasetransactie vergeleken; bewijs: `cbn-historical-live-validation-v1.json`.

- De drie kandidaten hadden bij die controle geen Wishlist- of noise-feedbackrelaties. Dit is een momentopname; een eventuele latere uitvoerder moet dat onder transactie opnieuw controleren.

- Exact voorstel: `cbn-historical-cleanup-proposal-v1.json`; digest: `a3c9fb00d3d9b26dc6c1e792567fb1a41aee2de8fae9ea1fdad5ba8bcf4d3fe8`.

- Volledig technisch rapport: `cbn-historical-review-v1.json`; kandidatenlijst: `cbn-historical-noise-candidates-v1.csv`.

## Volgende beslispoort

Eerst product-ownerbeoordeling van uitsluitend deze drie exacte kandidaten. Eventueel bouwen/testen van een exacte uitvoerder en daadwerkelijk verwijderen vereisen afzonderlijke toestemming. Bestaande brede cleanupcommando’s zijn hiervoor niet goedgekeurd. De overige historische Security Features-review volgt later, in afzonderlijke groepen.
