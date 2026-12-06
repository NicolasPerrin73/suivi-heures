# Suivi heures — v0.1.0

Application personnelle de saisie et de comparaison des heures. Cette première livraison met en place le socle technique et l’accès aux comptes.

## Architecture

- Interface : React, TypeScript et Vite (`client/`).
- API : Node.js et Express (`server/`).
- Données : MariaDB, accessible uniquement depuis l’API.
- En production, Express sert `dist/public`; la racine applicative Plesk contient `app.js`, les dépendances et la configuration serveur. Le document root public recommandé est `dist/public`.

## Préparation locale

1. Copier `.env.example` vers `.env` et renseigner le mot de passe local MariaDB et le secret SMTP directement dans ce fichier. `.env` est ignoré par Git.
2. Dans l’extension Database de VS Code, ouvrir la connexion MariaDB locale `suivi_heures_local` et exécuter une seule fois `database/migrations/001_auth.sql` sur cette base locale.
3. Dans un terminal PowerShell ouvert à la racine du dépôt, exécuter `npm install`, puis `npm run dev`.
4. Ouvrir `http://127.0.0.1:5173`.

La configuration SMTP reprend les paramètres vérifiés pour IONOS : `smtp.ionos.fr`, port `465`, chiffrement TLS implicite, authentification avec l’adresse complète de la boîte.

## Fonctions de cette version

- inscription avec prénom, nom, adresse e-mail et mot de passe d’au moins 12 caractères;
- confirmation d’adresse e-mail par lien à usage unique, valable 24 heures;
- connexion uniquement après confirmation, session serveur en cookie `HttpOnly`, `SameSite=Lax`;
- demande de réinitialisation et mise à jour par lien à usage unique, valable une heure;
- fermeture de session et révocation des sessions au changement du mot de passe;
- limitation simple des tentatives d’inscription, de connexion et de réinitialisation.

Les parcours d’inscription et de réinitialisation nécessitent un SMTP configuré. La page après connexion est provisoire; le planning arrivera dans une étape suivante.

## API

| Méthode | Route | Usage |
| --- | --- | --- |
| GET | `/api/health` | Vérifier API et connexion MariaDB |
| POST | `/api/auth/register` | Créer un compte et envoyer sa confirmation |
| GET | `/api/auth/verify?token=…` | Confirmer l’adresse e-mail |
| POST | `/api/auth/login` | Ouvrir une session |
| GET | `/api/auth/me` | Lire le profil de la session courante |
| POST | `/api/auth/logout` | Fermer la session courante |
| POST | `/api/auth/password/forgot` | Demander un lien de réinitialisation |
| POST | `/api/auth/password/reset` | Remplacer le mot de passe avec un jeton valide |

## Production Plesk

- Runtime prévu : Node.js `26.13.1`.
- Point de démarrage : `app.js`.
- Construire les ressources front-end avec `npm run build`; les fichiers web seront dans `dist/public`.
- Renseigner les variables du `.env.example` dans la configuration d’environnement de l’application Plesk, avec la base de production `admin_suivi_heures`. Ne pas déployer `.env` et ne pas recopier le secret SMTP dans le dépôt.
- Avant le premier démarrage, exécuter le SQL de `database/migrations/001_auth.sql` sur la base de production depuis l’outil Plesk/Database prévu à cet effet. Cette étape de production n’a pas été effectuée.
- Après pull Git, lancer l’installation des dépendances et la compilation via Plesk, puis redémarrer l’application Node. Le code n’a pas été déployé.

## Version

`0.1.0` — socle de l’application et accès aux comptes.
