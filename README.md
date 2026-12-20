# CamperDiscover: què ha canviat

- **Vehicles:** autocaravana, gran camper i small camper. A Planifica, a "Mides", pots posar l'alçada, la llargada, l'amplada i el pes reals de cada vehicle. Les rutes eviten els ponts i carrers amb límit d'alçada o d'amplada. Si el vehicle passa de 3,5 t, també eviten els límits de pes i de llargada (perfil de camió de Valhalla).
- **Pestanya Spots:** BTT, escalada, senderisme, trekking (GR i refugis), supermercats, àrees camper, càmpings, i pàrquings amb normes per a autocaravanes. Les dades són d'OpenStreetMap. Es poden cercar al llarg de la ruta triada o a prop d'un lloc. Des de cada spot pots fer "Porta-m'hi", que fa una ruta lineal fins allà, o "Afegeix a la ruta", que el posa com a punt de pas. Per a les rutes de BTT i senderisme, l'app busca el punt del recorregut més proper.
- **Restriccions:** l'app compara l'alçada, la llargada, l'amplada i el pes màxims, la prohibició d'autocaravanes o de pernocta, l'estada màxima, l'horari i la temporada amb el teu vehicle i la data triada. També pot amagar els llocs on no hi caps o que estan tancats.
- **park4night:** no té una API pública per a altres apps, i per això les seves dades no s'hi integren. Cada àrea, càmping o pàrquing té un enllaç per obrir la zona a park4night.

# Rutes: guia d'instal·lació

Aquesta guia explica, pas a pas, com posar l'app en línia perquè la puguis fer servir al mòbil (S23), a la tablet (S7 FE) i a l'ordinador, amb les rutes desades i sincronitzades entre tots tres.

Necessitaràs dues coses, totes dues gratuïtes:

- **Firebase** (de Google): guarda les teves rutes i et permet entrar amb el teu compte de Google.
- **GitHub Pages**: allotja l'app i li dona una adreça web amb https.

Calcula uns 20-30 minuts. Fes-ho des de l'ordinador.

> **Sobre els noms dels menús.** La consola de Firebase surt en castellà, encara que tinguis el compte de Google en català. Per això els noms dels botons de Firebase són en castellà, amb l'original en anglès entre parèntesis. GitHub només existeix en anglès.

---

## Abans de començar: provar-la sense instal·lar res

Descomprimeix `app-rutes-fase1.zip` i obre `index.html` amb Chrome. L'app funciona en **mode local**: les rutes es desen només en aquell navegador.

Obrint-la com a fitxer, el botó "Ubicació actual" pot no funcionar. Tria la sortida cercant-la o tocant el mapa.

---

## Part 1. Firebase: les teves dades sincronitzades

### 1.1 Crear el projecte

1. Ves a **https://console.firebase.google.com** i entra amb el teu compte de Google.
2. Fes clic a **Crea un projecte** (*Create a project*).
3. Nom del projecte: per exemple `rutes`. Accepta les condicions i fes clic a **Continua** (*Continue*).
4. A la pantalla de **Google Analytics**, desactiva l'interruptor. No el necessites. Fes clic a **Crea el projecte** (*Create project*).
5. Quan digui que el projecte està llest, fes clic a **Continua** (*Continue*).

### 1.2 Activar l'inici de sessió amb Google

1. Al menú de l'esquerra, obre **Seguridad** (*Security*) i fes clic a **Authentication**. També hi pots entrar des de la drecera **Authentication** d'"Accesos directos a proyectos".
2. Fes clic a **Comenzar** (*Get started*), si et surt.
3. A la pestanya **Método de acceso** (*Sign-in method*), tria **Google**.
4. Activa l'interruptor **Habilitar** (*Enable*).
5. A **Correo electrónico de asistencia del proyecto** (*Project support email*), tria el teu correu.
6. Fes clic a **Guardar** (*Save*).

### 1.3 Crear la base de dades

1. Al menú de l'esquerra, obre **Bases de datos y almacenamiento** (*Databases & Storage*) i fes clic a **Firestore Database**.
2. Fes clic a **Crear base de datos** (*Create database*).
3. Edició: si t'ho pregunta, tria **Standard**. Ubicació: tria **eur3 (europe-west)**, que és a Europa. Fes clic a **Siguiente** (*Next*).
4. Tria **Comenzar en modo de producción** (*Start in production mode*) i fes clic a **Crear** (*Create*).
5. Quan s'hagi creat, ves a la pestanya **Reglas** (*Rules*).
6. Esborra tot el text que hi ha i enganxa-hi el contingut del fitxer `firestore.rules` de l'app:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       // Cada usuari només pot llegir i escriure les seves pròpies dades.
       match /users/{uid}/{document=**} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```

7. Fes clic a **Publicar** (*Publish*).

Aquestes regles fan que **només tu** puguis llegir i escriure les teves rutes.

### 1.4 Registrar l'app web i copiar-ne la configuració

1. A la pàgina principal del projecte (**Descripción general del proyecto**), fes clic a **+ Agregar app** (*Add app*) i tria la icona web **`</>`**. També ho trobaràs a **Configuración** > **Configuración del proyecto**, a l'apartat **Tus apps**.
2. Sobrenom de l'aplicació: `Rutes`. **No** marquis "Configurar también Firebase Hosting" (*Also set up Firebase Hosting*). Fes clic a **Registrar app** (*Register app*).
3. Et mostrarà un codi amb un bloc `firebaseConfig` com aquest:

   ```js
   const firebaseConfig = {
     apiKey: "AIza...",
     authDomain: "rutes-xxxx.firebaseapp.com",
     projectId: "rutes-xxxx",
     storageBucket: "rutes-xxxx.appspot.com",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abcdef"
   };
   ```

4. Obre el fitxer `firebase-config.js` de l'app amb el Bloc de notes. Copia-hi cada valor dins de les cometes corresponents, per exemple `apiKey: "AIza..."`. Desa el fitxer.
5. Torna a Firebase i fes clic a **Ir a la consola** (*Continue to console*).

> Aquestes claus no són secretes: estan pensades per anar dins de l'app. La protecció la donen les regles del pas 1.3.

---

## Part 2. GitHub Pages: l'adreça web de l'app

GitHub està només en anglès.

### 2.1 Crear el compte

1. Ves a **https://github.com** i fes clic a **Sign up**.
2. Posa el teu correu, una contrasenya i un nom d'usuari. **Apunta't el nom d'usuari**, perquè formarà part de l'adreça de l'app.

### 2.2 Crear el repositori i pujar-hi l'app

1. Un cop dins, fes clic al **+** de dalt a la dreta i tria **New repository**.
2. **Repository name**: `rutes`.
3. Marca **Public**. Les pàgines gratuïtes de GitHub han de ser públiques. Les teves rutes no hi són: són a Firebase i només tu les pots veure.
4. Fes clic a **Create repository**.
5. A la pàgina que surt, fes clic a l'enllaç **uploading an existing file**.
6. Obre la carpeta descomprimida `app-rutes`. **Selecciona tot el que hi ha a dins**, no la carpeta en si: `index.html`, les carpetes `css`, `js`, `img`, `data`, `tools`, les icones, etc. Arrossega-ho a la finestra de GitHub.
7. Espera que es pugin tots els fitxers i fes clic a **Commit changes**.

### 2.3 Activar la pàgina web

1. Al repositori, ves a **Settings** (pestanya de dalt) i, al menú de l'esquerra, a **Pages**.
2. A **Build and deployment**:
   - **Source**: *Deploy from a branch*.
   - **Branch**: tria `main` i la carpeta `/ (root)`.
   - Fes clic a **Save**.
3. Espera un o dos minuts i recarrega la pàgina. A dalt hi sortirà l'adreça de l'app:
   **`https://EL-TEU-USUARI.github.io/rutes/`**

### 2.4 Autoritzar l'adreça a Firebase

Sense aquest pas, el botó "Entra amb Google" donarà error.

1. Torna a la consola de Firebase i obre **Authentication**.
2. Pestanya **Configuración** (*Settings*), apartat **Dominios autorizados** (*Authorized domains*).
3. Fes clic a **Agregar dominio** (*Add domain*) i escriu `EL-TEU-USUARI.github.io`, sense `https://` i sense `/rutes`.
4. Fes clic a **Agregar** (*Add*).

---

## Part 3. Instal·lar-la al mòbil i a la tablet

Fes-ho a cada aparell:

1. Obre **Chrome** i ves a `https://EL-TEU-USUARI.github.io/rutes/`.
2. Toca el menú **⋮** de dalt a la dreta i tria **Instal·la l'aplicació** o **Afegeix a la pantalla d'inici**.
3. Obre l'app des de la icona nova.
4. Toca **Entra amb Google** (a dalt a la dreta) i tria el teu compte.

Si abans havies desat rutes en aquell aparell en mode local, l'app les pujarà al teu compte automàticament.

### Opció recomanada a Google Maps

Perquè Google Maps no agafi autopistes de peatge entre punt i punt:

1. A Google Maps, calcula qualsevol ruta i toca **⋮** i després **Opcions de ruta**.
2. Activa **Evita els peatges**.
3. Activa **Recorda la configuració**.

Només cal fer-ho un cop.

---

## Part 4. Manteniment

### Actualitzar l'app quan hi hagi una versió nova

1. Descomprimeix el zip nou.
2. **Abans de pujar-lo, copia el teu `firebase-config.js` antic** a la carpeta nova, o torna a omplir-lo. Si no, l'app tornarà a mode local.
3. A GitHub, al repositori `rutes`, fes clic a **Add file** i després a **Upload files**. Arrossega-hi tot el contingut de la carpeta, que substituirà els fitxers antics, i fes clic a **Commit changes**.
4. En un parell de minuts, l'app dels aparells s'actualitza sola. Si no, tanca-la i torna-la a obrir.

### Còpia de seguretat a MEGA

A la pestanya **Rutes desades**, el botó **Exporta l'historial** descarrega un fitxer `.json` amb totes les rutes. Desa'l a MEGA de tant en tant. Amb **Importa** el pots recuperar.

### Actualitzar les carreteres (un parell de cops l'any)

El fitxer `data/catalunya.js` conté els trams de carretera de Catalunya amb el seu índex de corbes. Per actualitzar-lo, descarrega `cataluna-latest.osm.pbf` de https://download.geofabrik.de/europe/spain.html (fila **Cataluña**, enllaç **.osm.pbf**). Després demana a Claude que el torni a processar amb `tools/pbf_trams.py`.

Les altres zones es fan igual, a partir dels extractes de Geofabrik de cada regió, i s'ajunten amb `tools/merge_regions.py`:

| Fitxer | Regions de Geofabrik |
|---|---|
| `data/pirineus.js` | Andorra, Languedoc-Roussillon, Midi-Pyrénées |
| `data/arago-navarra-rioja.js` | Aragón, Navarra, La Rioja |
| `data/cantabric.js` | País Vasco, Cantabria, Asturias |
| `data/canaries.js` | Canary Islands (dins d'Àfrica) |

---

## Part 5. Historial i valoracions (fase 2)

### Marcar una sortida com a feta

1. Quan tornis, obre la ruta i toca **Marca-la com a feta**. També ho pots fer des de **Desades**, amb el botó **Feta**.
2. Tria el dia i el vehicle. Si no l'has feta sencera, desmarca les etapes que no has fet.
3. Si vols, valora cada tram amb estrelles (1-5) i etiquetes ("Paisatge", "Asfalt dolent", etc.). Si toques dos cops la mateixa estrella, la valoració s'esborra. A dalt hi ha un mapa petit amb els trams numerats: toca un tram de la llista o del mapa (o valora'l) i es ressalta en blau perquè vegis exactament quin és. **Tota la ruta** torna a mostrar-la sencera.
4. Toca **Desa a l'historial**.

L'app divideix la ruta en trams per carretera (BV-1221, B-122…). Si tornes a passar per una carretera, la reconeix per la forma i hi suma una vegada més.

### Com afecten les valoracions a les propostes

- Els trams de 4★ i 5★ surten més sovint.
- Els trams d'1★ i 2★ gairebé no surten.
- Cada proposta indica per quins trams ja hi has passat, amb la teva valoració.

### Pestanya Historial

- Mapa de tots els trams que has fet. El color indica la valoració i el gruix, quantes vegades l'has fet.
- Filtres per vegades, valoració i vehicle.
- Llista de trams, on pots canviar la valoració o esborrar-los, i llista de sortides.

### Valorar una carretera sense sortida registrada

1. A **Historial**, toca **Valora una carretera**. Serveix per a carreteres que ja coneixes però de les quals no tens cap sortida registrada a l'app.
2. Toca al mapa on comença la carretera i després on acaba. L'app hi traça el camí en blau i en mostra el nom, els km i si és suau o revirada.
3. Si el camí no segueix la carretera que vols, toca un punt al mig de la carretera bona (en pots posar tants com calgui). **Desfés el punt** treu l'últim.
4. Posa-hi les estrelles i, si vols, etiquetes, i toca **Desa la valoració**.

Al mapa i a la llista surt com la resta de trams (a la llista hi diu "valorada a mà") i compta per a les propostes igual que les altres valoracions. Si després hi fas una sortida i la marques com a feta, se li sumen les vegades. Al filtre **Vegades**, **Amb sortides registrades** amaga les valorades a mà.

### Només entre setmana

A l'Historial hi ha la llista de zones i carreteres que vols evitar els dissabtes, diumenges i festius de Catalunya (els festius locals no hi són). Pots afegir-hi:

- **Una carretera**: la referència, per exemple `BV-5114`.
- **Una zona**: cerca un poble o una muntanya i tria'n el radi.

El botó **Afegeix Montserrat i el Montseny** les afegeix d'un cop.

Si la sortida és en cap de setmana o festiu, a **Planifica** apareix un avís sota la data, amb una casella per no evitar-les aquell dia. Si alguna proposta hi passa igualment, se t'avisa.

---

## Part 6. Temps, gasolineres, dinar i compartir (fase 3)

Quan tries una ruta, a sota hi ha l'apartat **Al llarg de la ruta**.

### Temps previst

Previsió d'Open-Meteo als punts de la ruta, a l'hora que hi passaràs (comptant les parades). Avisa de pluja, risc de gel (3 °C o menys), neu i ratxes de vent fortes (55 km/h amb la moto, 80 amb el cotxe). Només arriba a 15 dies vista.

### Gasolineres

- Gasolineres a menys d'1 km de la ruta amb el carburant triat a **Planifica → Carburant**: per defecte, **98** amb el 370Z i **95** amb la moto. Es pot canviar a 95, 98 o dièsel (per exemple, amb un cotxe de lloguer) i queda desat amb la ruta. Per a cada una, el preu i si serà oberta quan hi passis.
- Si l'autonomia que has posat no arriba, et suggereix la més barata oberta dels últims 60 km abans de quedar-te sense marge. Amb **Afegeix la parada** (o **Para-hi**) s'afegeix a la ruta, amb 10 minuts de parada.
- Dades del Ministeri per a Espanya i del Ministère de l'Économie per a França, actualitzades cada poques hores. Andorra no publica els preus i no hi surt.

### Dinar

1. A **Planifica**, marca **Vull parar a dinar** i tria l'hora i quanta estona.
2. En triar la ruta, surten els pobles amb restaurants per on passaràs cap a aquella hora (d'OpenStreetMap). Toca **Para-hi** en un restaurant, o busca un lloc concret.
3. La parada talla l'etapa de Google Maps: l'etapa següent comença després de dinar, i les hores de pas ja compten la parada.

**Restaurants preferits:**

- **Desar-ne:** toca l'estrella ☆ al costat d'un restaurant de la llista per dinar o al mapa. També els pots buscar a **Desades → Restaurants preferits**.
- **A la llista per dinar:** quan la ruta hi passa a menys de 5 km, surten primer, amb l'hora a què hi passaràs.
- **Fer que la ruta hi passi:** a **Planifica → Dinar → On**, tria'n un. La ruta hi passarà i serà la parada per dinar.
- **Com a punt de pas:** des de la llista de preferits, sense que sigui la parada per dinar.

Els restaurants surten d'OpenStreetMap: en poden faltar i no se sap si obren aquell dia. Truca abans. Si el servidor tarda, espera mig minut.

Les parades (dinar o benzina) es veuen al mapa amb una **D** o una **B**. Es poden treure des de l'apartat corresponent o en mode **Retoca la ruta**, tocant el punt.

### Radars

- **On surten:** els radars fixos i de tram a menys de 100 m de la ruta, al mapa (**R**: fix; **T**: inici d'un tram) i a l'apartat **Radars**, amb el km, la carretera i el límit de velocitat quan se sap. Cada proposta en mostra el resum.
- **Fonts:** DGT (fitxer `data/radars-dgt.js`, que una tasca automàtica de GitHub actualitza cada dilluns; si falla, vegeu `tools/radars_dgt.md`) i Servei Català de Trànsit (en directe). Al País Basc i Andorra, OpenStreetMap.
- **No hi surten:** els radars mòbils ni els carros radar.
- **A França** la llei prohibeix indicar on són els radars, i no se'n mostra cap.

Les rutes no eviten els trams amb radar.

### Compartir

El botó **Comparteix** obre el menú de compartir del mòbil (WhatsApp, correu…) amb el resum de la ruta i l'enllaç de Google Maps de cada etapa. Si l'aparell no el té, el text es copia. Per passar la ruta exacta a un altre GPS, fes servir **Descarrega GPX**.

---

## Part 7. Viatges de diversos dies

A la pestanya **Viatges**:

1. Toca **Nou viatge**. Posa-hi un nom, tria el vehicle, d'on surts (i on tornes), el primer dia i l'hora de sortida.
2. Per a cada dia, indica on dorms aquella nit (un poble o un hotel), o marca:
   - **Dormo al mateix lloc que la nit abans**: aquell dia és una volta circular des de l'allotjament.
   - **Torno a casa** (o **Dormo a casa**): el dia acaba a la sortida.
3. Per a cada dia, tria les hores de conducció, si vols corbes revirades o suaus i l'hora de sortida.
4. Toca **Genera les rutes**. L'app fa la ruta de cada dia, una darrere l'altra, procurant que cada dia passi per carreteres diferents. Si un dia la ruta més directa ja és més llarga que les hores que vols, t'ho avisa.
5. Toca **Desa el viatge**: es sincronitza com la resta.

A cada dia:

- **Obre el dia** l'obre a Planifica amb tot el detall: etapes de Google Maps, temps, gasolineres, dinar i retoc. Si hi canvies alguna cosa, toca **Desa els canvis al viatge** i després desa el viatge.
- **Una altra proposta** en fa una altra per a aquell dia.
- Si canvies on dorms, les hores o el grau, el dia queda marcat perquè el tornis a generar. **Genera les rutes** només refà els dies que han canviat.

Al mapa, cada dia té un color i els allotjaments surten numerats. Si el dia cau en cap de setmana o festiu, s'aplica la llista **Només entre setmana**.

---

## Part 8. Trànsit (TomTom)

Opcional. A **Planifica → Més opcions**, marca **Mostra el trànsit (TomTom)**. Quan està activat:

- **Al mapa:** les carreteres es pinten segons la circulació (verd: fluida; taronja i vermell: lenta o aturada), amb les icones de les incidències.
- **A Al llarg de la ruta:** l'apartat **Trànsit ara** llista les retencions, els accidents, les obres i els talls que hi ha a la ruta, amb el km i el retard.

És el trànsit **d'ara mateix**: si planifiques per a un altre dia, torna-ho a mirar just abans de sortir. Per amagar-lo, desmarca la casella.

### Aconseguir la clau (gratuïta, un sol cop)

1. Ves a https://my.tomtom.com i crea un compte. No cal targeta.
2. Crea una clau d'API (API key) amb accés a la **Traffic API**.
3. Recomanat: a la configuració de la clau, limita-la al domini `jauz370.github.io`, perquè ningú més la pugui fer servir.
4. Copia-la i enganxa-la a **Més opcions → Clau de TomTom**. Es desa al teu compte, i la tindràs a tots els aparells.

El pla gratuït dona prou consultes cada mes per a un ús personal. Si mai s'acaben, l'app t'ho dirà.

---

## Si alguna cosa no funciona

| Què passa | Què fer |
|---|---|
| A dalt diu **Mode local** i no surt "Entra amb Google" | `firebase-config.js` és buit o no s'ha pujat. Revisa el pas 1.4 i torna'l a pujar a GitHub. |
| "Entra amb Google" dona un error de domini (*unauthorized domain*) | Falta el pas 2.4. |
| Entres però no es desen les rutes | Revisa les regles del pas 1.3 i que hagis fet clic a **Publicar**. |
| La pàgina de GitHub diu 404 | Espera uns minuts després del pas 2.3. Comprova que `index.html` és a l'arrel del repositori i no dins d'una carpeta `app-rutes`. |
| El mapa surt en blanc | Recarrega la pàgina. Si continua, canvia el mapa de fons amb el selector de dalt a la dreta. |

---

## Com funciona (resum tècnic)

- **Rutes**: Valhalla (servidor públic de FOSSGIS), amb perfil de moto o de cotxe, sense pistes i evitant autopistes al tram de corbes. Els temps s'ajusten perquè s'acostin als de Google Maps.
- **Índex de corbes**: corbes per km + revolts tancats per km (corba: radi < 175 m; revolt tancat: radi < 60 m). **Suau** < 6, **revirada** ≥ 6. Els trams de 14 o més (com l'accés a Mura) es marquen com a molt revirats.
- **Generador**: encadena 1-3 trams sencers del grau triat que encaixin amb la durada i posa un punt de pas al mig de cada tram. Proposa 3 rutes amb carreteres diferents. Cada proposta mostra el % del temps per carreteres revirades, suaus i per poblacions, i avisa si el grau no arriba al 60 % o si hi ha peatge.
- **Etapes de Google Maps**: com a màxim 9 punts de pas per etapa. Dins de les poblacions grans no se'n posen, perquè Google triï el camí més ràpid.
- **Historial**: cada sortida feta es divideix en trams per carretera, que es reconeixen per la forma (no pel nom). Les valoracions multipliquen el pes dels trams al generador (1★ × 0,15, 2★ × 0,45, 3★ × 1, 4★ × 1,45, 5★ × 1,9).
- **Dades de carreteres**: dels fitxers de `data/` (Catalunya, Pirineus francesos i Andorra, Aragó-Navarra-Rioja, País Basc-Cantàbria-Astúries, Canàries), que només es baixen quan la ruta hi passa. Fora d'aquestes zones, d'Overpass per quadrícules, que es guarden a l'aparell 60 dies.

### Fitxers

- `index.html` i `css/app.css`: la pantalla.
- `js/geo.js`: geometria i índex de corbes.
- `js/services.js`: serveis externs (rutes, cerca de llocs, carreteres).
- `js/generator.js`: el generador de rutes.
- `js/stages.js`: etapes, enllaços de Google Maps i GPX.
- `js/extras.js`: temps, gasolineres, radars, dinar i text per compartir.
- `data/radars-dgt.js`: radars de la DGT (com actualitzar-lo: `tools/radars_dgt.md`).
- `js/history.js`: historial de trams, valoracions i llista "només entre setmana".
- `js/store.js`: desament (local o Firebase).
- `js/app.js`: el funcionament de la pantalla.
- `firebase-config.js`: la teva configuració de Firebase.
- `firestore.rules`: les regles de seguretat de la base de dades.
- `data/*.js`: carreteres de cada zona. © OpenStreetMap contributors, llicència ODbL.
- `tools/pbf_trams.py` i `tools/merge_regions.py`: els programes que generen els fitxers de `data/`.
