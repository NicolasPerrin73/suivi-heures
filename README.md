# Suivi heures — v1.0.0

Application personnelle de saisie et de suivi des heures. La v1.0.0 réunit le pointage hebdomadaire, le calendrier des absences, les réglages personnels et le relevé des heures majorées par période.

## Architecture

- Interface : React, TypeScript et Vite (`client/`).
- API : Node.js et Express (`server/`).
- Données : MariaDB, accessible uniquement depuis l’API.
- En production, Express sert `dist/public`; la racine applicative Plesk contient `app.js`, les dépendances et la configuration serveur. Le document root public recommandé est `dist/public`.

## Préparation locale

1. Copier `.env.example` vers `.env` et renseigner le mot de passe local MariaDB et le secret SMTP directement dans ce fichier. `.env` est ignoré par Git.
2. Dans le terminal local de VS Code, à la racine du dépôt, exécuter `npm.cmd ci` pour installer les dépendances.
3. Exécuter `npm.cmd run db:migrate`. Vérifier que la cible affichée est `127.0.0.1:3306/suivi_heures_local` avant de continuer. La migration est suivie et peut être relancée sans recréer les tables.
4. Exécuter `npm.cmd run dev` dans le même terminal.
5. Ouvrir `http://127.0.0.1:5173`.

Depuis le terminal local, `npm.cmd test` vérifie les règles du compteur hebdomadaire sans connexion à MariaDB.

La configuration SMTP reprend les paramètres vérifiés pour IONOS : `smtp.ionos.fr`, port `465`, chiffrement TLS implicite, authentification avec l’adresse complète de la boîte.

## Fonctions de cette version

- inscription avec prénom, nom, adresse e-mail et mot de passe d’au moins 12 caractères;
- confirmation d’adresse e-mail après un clic explicite dans l’application, lien valable 24 heures et ouverture automatique de la session;
- renvoi du mail de confirmation si le lien a expiré ou a déjà été utilisé;
- connexion uniquement après confirmation, session serveur en cookie `HttpOnly`, `SameSite=Lax`;
- demande de réinitialisation et mise à jour par lien à usage unique, valable une heure;
- fermeture de session et révocation des sessions au changement du mot de passe;
- limitation simple des tentatives d’inscription, de connexion et de réinitialisation.
- saisie et validation explicite d’une semaine de pointage, avec préremplissage en brouillon;
- calendrier mensuel intégré avec numéros de semaine et accès à l’édition de chaque journée;
- enregistrement personnel des absences : CP, RTT, arrêt maladie, accident du travail, congé familial, formation et autre absence;
- absence sur une ou plusieurs dates, en journée complète, demi-journée ou plage horaire, avec commentaire facultatif;
- une absence complète exclut le pointage travaillé du jour; une absence partielle peut coexister avec les heures réellement travaillées;
- les CP créditent les heures prévues qui sont couvertes par l’absence (7 h 30 pour un jour complet du lundi au vendredi, 4 h le matin, 3 h 30 l’après-midi). La pause est exclue. Les autres motifs, dont le jour férié non travaillé, sont désactivés par défaut. Les bascules individuelles permettent de choisir les motifs crédités;
- suppression d’une absence depuis l’édition de sa journée.
- détection des jours fériés nationaux de France métropolitaine. Le préremplissage laisse ces dates sans horaires et la semaine validée affiche les heures travaillées à 200 % les dimanches et jours fériés, comptées une seule fois.

Les parcours d’inscription et de réinitialisation nécessitent un SMTP configuré. Les taux du dimanche et des fériés et la durée du palier à 125 % se règlent par profil avec une date d’effet.

La saisie hebdomadaire propose sept jours, préremplit du lundi au vendredi avec 08 h 00–12 h 00 et 12 h 45–16 h 15, et laisse le week-end disponible. Les horaires ne sont comptabilisés qu’après validation et enregistrement. Les durées sont recalculées côté serveur, y compris si la fin de journée est après minuit.

## API

| Méthode | Route | Usage |
| --- | --- | --- |
| GET | `/api/health` | Vérifier API et connexion MariaDB |
| POST | `/api/auth/register` | Créer un compte et envoyer sa confirmation |
| GET | `/api/auth/verify?token=…` | Ouvrir l’écran de confirmation sans consommer le jeton |
| POST | `/api/auth/verify` | Confirmer l’adresse et ouvrir une session |
| POST | `/api/auth/verification/resend` | Renvoyer le mail de confirmation |
| POST | `/api/auth/login` | Ouvrir une session |
| GET | `/api/auth/me` | Lire le profil de la session courante |
| GET | `/api/weeks?weekStart=YYYY-MM-DD` | Lire sa semaine ou le préremplissage non comptabilisé |
| PUT | `/api/weeks/:weekStart` | Valider et enregistrer les sept jours du profil connecté |
| GET | `/api/comparisons` | Lire les douze dernières périodes comparées du profil connecté |
| POST | `/api/comparisons` | Calculer le relevé par taux et conserver le dernier résultat de la période dans l’historique |
| GET | `/api/absences?from=YYYY-MM-DD&to=YYYY-MM-DD` | Lire ses absences sur une période |
| POST | `/api/absences` | Enregistrer une absence sur une ou plusieurs dates |
| DELETE | `/api/absences/:date` | Supprimer son absence à une date |
| POST | `/api/auth/logout` | Fermer la session courante |
| POST | `/api/auth/password/forgot` | Demander un lien de réinitialisation |
| POST | `/api/auth/password/reset` | Remplacer le mot de passe avec un jeton valide |

## Production IONOS/Plesk — commandes via VS Code SSH

- Runtime prévu : Node.js `26.13.1`.
- Point de démarrage : `app.js`.
- Construire les ressources front-end avec `npm run build`; les fichiers web seront dans `dist/public`.
- Les variables de l’application web sont enregistrées dans **Plesk → Node.js → Environnement**, avec la base `admin_suivi_heures`. Les secrets ne sont pas dans Git.
- Pour les commandes serveur, utiliser le terminal intégré de VS Code connecté au serveur par SSH. Plesk Git étant en mode manuel, effectuer son pull et son déploiement séparément avant les commandes SSH.
- Dans le terminal distant, confirmer l’hôte SSH et le dossier de l’application avant les commandes. Exécuter `npm ci --include=dev`, puis `npm run build`, en vérifiant le succès de chaque commande. Exécuter `npm run db:migrate` uniquement si la version apporte un nouveau fichier SQL; le lanceur affiche l’hôte et le nom de la base ciblée. Ne poursuivre que si la cible est `localhost:3306/admin_suivi_heures`.
- Les variables de Plesk ne sont pas nécessairement présentes dans une session SSH. Avant `db:migrate`, vérifier qu’elles sont disponibles sans afficher leurs valeurs secrètes; si elles ne le sont pas, fournir au terminal les variables DB de production de manière temporaire et protégée, puis effacer le secret de la session.
- Pour une mise à jour sans changement de schéma, effectuer le pull et le déploiement Git dans Plesk, lancer `npm ci --include=dev` puis `npm run build` en SSH, redémarrer l’application Node dans Plesk et contrôler la page ainsi que `/api/health`. La migration de la base n’est nécessaire que si la version apporte un nouveau fichier SQL.

## Version

`1.0.0` — première version utilisable du suivi des heures, des absences et des relevés.
