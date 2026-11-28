# Atheryon — progetto PWA iniziale

Atheryon è una prima versione web installabile (PWA) per consegne tra turni e gestione dell'elenco dei ricoverati. Condivide i dati tramite Supabase e aggiorna in tempo reale le modifiche degli altri utenti autenticati.

## Configurazione

1. Installa Node.js LTS sul computer.
2. Estrai la cartella e aprila nel terminale.
3. Esegui `npm install`.
4. Copia `.env.example` in `.env`.
5. Inserisci nel file `.env`:
   - `VITE_SUPABASE_URL`: URL del progetto (senza `/rest/v1/`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: Publishable key Supabase
6. Esegui `npm run dev` per provarla in locale e `npm run build` per creare la cartella `dist`.

## Accessi

Crea/invita gli account del personale da Supabase → Authentication → Users. Non abilitare la registrazione pubblica. Ogni collega deve avere un account individuale. Non condividere credenziali.

## Attenzione prima dell'uso operativo

Questa è una base tecnica iniziale, non un prodotto clinico certificato. Prima di inserire dati reali servono verifica delle policy RLS, procedura di invito/uscita del personale, backup e ripristino testati, HTTPS/hosting, valutazione GDPR e approvazione della struttura. Usa solo dati fittizi durante i test. La Publishable key può stare nel client; la Secret/service_role key non deve mai essere inserita nell'app.

## Funzioni presenti

- Accesso con email e password Supabase.
- Selezione data e turno (Mattina, Pomeriggio, Notte).
- Creazione e modifica scheda paziente.
- Aggiornamenti distinti per paziente, data e turno.
- Dimissione con conservazione nello storico.
- Ricerca pazienti e sincronizzazione realtime.

Il file `.env` è già stato precompilato con l'URL e la Publishable key forniti durante la configurazione. Non caricare mai nel progetto una chiave `secret` o `service_role`.
