# Effektiv – Plateforme de partage de profils

Plateforme qui permet aux consultants d'Effektiv de partager des profils candidats avec leurs clients, à partir des projets de recrutement Jarvi.

- **Emails envoyés**, par Jarvi (MAIL_TRANSPORT=jarvi) : ils partent des boîtes mail connectées à Jarvi et apparaissent dans l'historique de la fiche du destinataire.
  - depuis la boîte du consultant, au client : invitation, nouveaux profils partagés (un email groupé), réponse à un commentaire ;
  - depuis recrutement@effektiv.fr : liens de connexion, récapitulatif quotidien des consultants (à 8 h, réglable avec DIGEST_HOUR).
  - Jarvi n'envoie qu'à une fiche Jarvi : le destinataire doit avoir une fiche avec cette adresse (c'est le cas des contacts rattachés aux projets). Sinon, la plateforme utilise le service SMTP s'il est configuré.
- **Mise à jour** : Jarvi est vérifié toutes les 2 minutes (changements de statut) et toutes les fiches partagées sont relues chaque heure (FULL_REFRESH_MINUTES). Un projet en stand-by reste visible chez le client (STANDBY_CLOSES_SHARE=false) ; un projet archivé ne l'est plus.
- **Côté consultant** : pour chaque projet Jarvi, il choisit les statuts à partager, masque au besoin certains profils, choisit les informations visibles (avec un mode anonyme) et invite par email les contacts clients rattachés au projet.
- **Côté client** : connexion par lien magique (sans mot de passe). Le client consulte les profils, les note de 1 à 5, les valide, les refuse avec un motif, demande à les rencontrer (date d'entretien, disponibilités) et commente. Ses collègues voient ses avis.
- **Temps réel** : les écrans se mettent à jour instantanément. Les nouveaux candidats d'un statut partagé apparaissent chez le client en moins de 2 minutes.
- **Retour dans Jarvi** : chaque décision et chaque commentaire du client est écrit dans l'historique du candidat (interaction « Présentation Client » quand le client valide ou veut rencontrer le profil, ce qui déclenche l'automatisation Jarvi de passage au statut Présentation ; interaction « Autres » pour les refus, notes et commentaires, qui ne déclenche rien). Le consultant reçoit chaque matin un récapitulatif des retours de ses clients.
- **Fermeture automatique** : dès qu'un projet passe en « Archivé », « Terminé » ou « Standby » dans Jarvi, le client ne voit plus rien.

## Architecture

| Élément | Technologie |
|---|---|
| Serveur | Node.js 22, TypeScript, Fastify (`server/`) |
| Interface | React + Vite (`web/`), servie par le serveur |
| Base de données | PostgreSQL (migrations SQL dans `server/migrations`, appliquées au démarrage) |
| Temps réel | Server-Sent Events (`/api/events`) |
| Emails | Par Jarvi, depuis les boîtes mail des consultants et de recrutement@effektiv.fr (SMTP en secours) |
| Jarvi | API REST + GraphQL avec la clé privée, synchronisation toutes les 2 minutes |

### Pourquoi une vérification toutes les 2 minutes et pas un webhook ?
Les webhooks Jarvi signalent les modifications de profils, mais pas les changements de statut d'un candidat dans un projet.
La plateforme interroge donc Jarvi toutes les `SYNC_INTERVAL_SECONDS` (120 par défaut). Quand rien n'a bougé, c'est une seule requête légère :
le quota Jarvi (5 minutes de calcul par heure en semaine) est largement respecté.

### Points d'attention Jarvi
- La lecture des statuts de projet et l'écriture dans l'historique passent par l'API GraphQL de Jarvi, que Jarvi ne garantit pas stable.
  Il est conseillé de prévenir Jarvi de cet usage.
- Seuls les candidats visibles par le client sont copiés dans la base de la plateforme, avec uniquement les informations nécessaires.

## Sécurité et RGPD
- Le serveur ne transmet au client **que** les champs cochés par le consultant (`server/src/fields.ts`, testé dans `server/test`).
  Le mode anonyme masque toujours le nom, les coordonnées, LinkedIn et les documents.
- Les liens magiques sont à usage unique, et seule leur empreinte est stockée. Un clic est demandé à l'arrivée, pour que les antivirus de messagerie ne consomment pas le lien.
- Un contact retiré du projet dans Jarvi, ou dont l'accès est retiré par le consultant, perd l'accès immédiatement.
- Les consultants se connectent avec leur email `@effektiv.fr`, à condition d'être un utilisateur actif de Jarvi.
- Hébergement et base de données à prévoir en Europe.

## Configuration
Copier `.env.example` en `.env` et renseigner les valeurs (clé API Jarvi privée, base de données, SMTP, adresse publique, secret des cookies).
`JARVI_WRITE_ENABLED=false` permet de tester sans rien écrire dans Jarvi.

## Développement
```bash
npm install
npm run dev:server   # serveur sur le port 3000 (variables d'environnement requises)
npm run dev:web      # interface sur le port 5173, avec relais vers le serveur
npm test             # tests
npm run typecheck
```

## Mise en production
L'image Docker (`Dockerfile`) contient tout. Elle a besoin d'une base PostgreSQL et des variables de `.env.example`.
Hébergement conseillé en France, par exemple Clever Cloud ou Scaleway (application Node ou Docker et PostgreSQL managé, région Paris).
Elle se lance en une seule instance : le temps réel et la synchronisation tournent dans le même processus.
