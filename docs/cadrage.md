# Cadrage — Suivi des heures

Version du document : 1.0.0, 6 décembre 2026
État : la v1.0.0 réunit le pointage, les absences, les réglages personnels et le relevé d’heures par période. La mise en production suit la procédure par étapes.

## Objectif

Application web officieuse de suivi individuel des heures pointées, pour vérifier les heures supplémentaires rémunérées sur les bulletins de paie. L’application n’effectue aucune validation hiérarchique et ne remplace pas le bulletin de paie.

## Périmètre fonctionnel

### Comptes et profils

- Plusieurs salariés disposent chacun de leur propre compte et de leur propre profil.
- Un utilisateur consulte et modifie uniquement ses données personnelles de pointage.
- Inscription ouverte avec prénom, nom, adresse e-mail et mot de passe.
- Vérification de l’adresse e-mail à l’inscription.
- Réinitialisation du mot de passe par lien envoyé par e-mail.
- Chaque utilisateur peut modifier son prénom et son nom dans son profil.
- Adresse d’envoi prévue : `no-reply@planning.minidev.fr`.
- Aucun rôle de responsable ni validation des pointages.

### Pointages et calendrier

- Contrat hebdomadaire prévu : 37 h 30.
- Semaine usuelle de cinq jours, avec possibilité de travailler le week-end.
- Saisie d’une semaine complète et modification d’un jour en cliquant dessus dans le planning.
- Quatre heures à saisir par journée : début et fin du travail, début et fin de l’unique pause.
- Une plage de travail par jour; un passage après minuit reste possible même s’il est rare.
- Préremplissage par défaut : 08 h 00–12 h 00 et 12 h 45–16 h 15 du lundi au vendredi. Chaque profil peut modifier ses jours habituels et leurs quatre horaires, week-end compris, à partir de la date d’effet des réglages. Le seuil de comparaison reste à 37 h 30.
- Les valeurs préremplies sont seulement une aide : elles ne sont pas comptées avant validation de la semaine.
- Le compteur ne progresse qu’après validation de la saisie de la semaine.
- Affichage du numéro de semaine et calendrier avec vue mensuelle.

### Heures supplémentaires, absences et jours fériés

- Calcul hebdomadaire à partir des 37 h 30 prévues au contrat.
- Les CP créditent par défaut les heures prévues au planning dans le seuil hebdomadaire. Le crédit couvre les plages prévues dans la journée, la demi-journée ou les heures d’absence saisies, en excluant la pause et les plages sans travail prévu. RTT, arrêt maladie, jour férié non travaillé et autres absences sont désactivés par défaut. Les bascules individuelles figurent dans la maquette des réglages.
- Saisie des absences déjà validée : types convenus précédemment, une ou plusieurs journées, demi-journée ou plage horaire, commentaire facultatif. Ne pas rouvrir cette décision.
- Une absence déclarée en journée complète exclut le pointage travaillé à cette date. Une absence partielle peut coexister avec du travail réellement effectué. Le compteur distingue le travail pointé du crédit d’absence applicable.
- Les jours fériés nationaux suivent le calendrier de France métropolitaine et s’affichent automatiquement. Ils sont laissés sans horaires dans le préremplissage. Si des heures sont pointées, le taux par défaut est de 200 % sur les minutes travaillées pendant le jour férié. Un jour férié tombant un dimanche est compté une seule fois à ce taux. Les heures d’un pointage qui traverse minuit suivent le taux de leur date réelle.
- Les règles de seuil hebdomadaire et les règles liées aux absences devront pouvoir être ajustées individuellement.
- Les taux de majoration par défaut comprennent 125 % et 150 % pour les heures supplémentaires, et 200 % pour les heures travaillées le dimanche ou un jour férié.
- Les taux du dimanche et des jours fériés sont modifiables individuellement. Quand les deux s’appliquent à la même date, le plus élevé est retenu une seule fois.
- Les réglages s’appliquent par semaine entière à partir du lundi choisi, au plus tôt le lundi suivant. Chaque semaine utilise la dernière configuration applicable à sa date de début. Les semaines précédentes gardent leurs propres règles.
- Les majorations ne se cumulent pas; une seule règle s’applique à une même heure.
- Pour le seuil de 37 h 30, les heures déjà majorées créditent au plus l’horaire prévu à leur date. Le compteur ajoute ensuite toutes les heures à 200 % au dépassement restant à répartir entre 125 % et 150 %. Exemple : 8 h 01 travaillées un mercredi férié prévu à 7 h 30 et 8 h 30 travaillées le vendredi, avec 7 h 30 sur chacun des trois autres jours ouvrés, donnent 9 h 01 au total (8 h 01 à 200 % et 1 h à répartir).
- L’application ventile par défaut les huit premières heures supplémentaires calculées à 125 % et les suivantes à 150 %. Ce réglage est modifiable. Le repère de huit heures est le barème supplétif du Code du travail, repris par le Code du travail numérique pour les commerces de gros.
- Aucun décompte annualisé n’est connu à ce stade. Le contrat comporte 2,5 jours de RTT par an.

### Relevé d’heures

- Pas de saisie des montants ou des heures inscrits sur le bulletin.
- L’utilisateur choisit librement une période de pointage à comparer à une paie mensuelle.
- La période de pointage peut traverser des semaines et ne correspond pas nécessairement au mois du bulletin.
- L’écran présente les heures de l’application ventilées par taux pour faciliter la comparaison manuelle avec le bulletin.
- Chaque semaine de la période affiche son compteur et ses taux. Si elle est partiellement couverte, le relevé affiche aussi le sous-total retenu pour les dates sélectionnées. Les semaines non validées sont repérées individuellement.
- La date d’acquisition filtre les heures après le calcul de la semaine entière. Le dépassement ordinaire est affecté aux dernières minutes ordinaires travaillées, en commençant par le taux à 125 %. Les heures du dimanche et des fériés suivent leur date de travail, y compris après minuit.
- Seules les semaines validées alimentent le relevé. L’historique personnel conserve les dates et le mois indicatif des périodes consultées. Reprendre une période relance le calcul avec les pointages enregistrés et les règles applicables à chaque semaine.

## Périmètre visuel validé

- Interface moderne et facile à utiliser, avec une saisie et une visualisation du planning proches du parcours de référence fourni par l’utilisateur, sans reprendre ses anciens choix fonctionnels obsolètes.
- Page de saisie hebdomadaire validée : planning cliquable, modification par jour, numéro de semaine, compteurs avec contraste corrigé, et calendrier mensuel.
- Page de comparaison d’une période validée; la phrase sous « Comparer une période » a été retirée.
- Dans les réglages, les options oui/non sont présentées comme des bascules.
- Dans les vues semaine et mois, chaque motif d’absence conserve son libellé et utilise une couleur distincte.
- Les maquettes approuvées restent la référence de réalisation; les règles métier ci-dessus priment sur l’ancien site de référence.

## Environnement technique préparé

- Dépôt GitHub `NicolasPerrin73/suivi-heures`, clone local dans `D:\Documents\Dev\planning\suivi-heures`. La production suit `main`; le travail courant reste sur la branche `v0.2` jusqu’à validation explicite d’un changement de branche.
- Les versions v0.1.0 à v0.1.3 sont poussées; la v0.1.3 est déployée en production.
- Sous-domaine : `planning.minidev.fr`.
- Le DNS et l’hébergement Plesk ont été configurés pendant la préparation; certificat Let's Encrypt obtenu pour le sous-domaine.
- Plesk Git utilise la clé de déploiement en lecture seule; pull et déploiement manuels.
- Node.js 26.13.1 est activé en production; la racine publique Plesk est `dist/public`.
- Base MariaDB de production `admin_suivi_heures`, associée à `planning.minidev.fr`, et base locale distincte `suivi_heures_local` préparées. Les migrations `001_auth.sql` et `002_weekly_entries.sql` sont appliquées pour les versions précédentes. La migration `003_absences.sql` crée le stockage privé des absences et devra être appliquée en production au déploiement de la v0.3.0. Les migrations sont suivies par `schema_migrations`.
- Boîte IONOS `no-reply@planning.minidev.fr` créée et utilisable.
- Paramètres IONOS consultés : SMTP `smtp.ionos.fr`, port `465`, TLS/SSL activé, authentification requise; nom d’utilisateur : adresse complète de la boîte.
- Le mot de passe de la boîte reste uniquement chez l’utilisateur et dans le secret SMTP de Plesk; il n’est jamais enregistré dans le dépôt, le chat ou un fichier SQL.

## Points restant à traiter avant la mise en production

1. Confirmer, à partir du contrat ou d'un document RH, comment les 37 h 30 hebdomadaires et les 2,5 jours de RTT annuels sont organisés. Le seuil personnel de comparaison reste 37 h 30 selon la décision de l'utilisateur; ce réglage ne prétend pas établir le seuil légal.
2. Pour la v0.4.0, appliquer `005_user_calculation_settings.sql`. Les heures supplémentaires sont réparties entre 125 % et 150 % dès que la durée du premier taux est définie. Pour la comparaison, appliquer aussi la migration `006_comparison_history.sql`.

## Vérification documentaire — heures supplémentaires et jours fériés

Recherche effectuée le 6 décembre 2026 dans le Code du travail et la convention collective officielle. Ces textes donnent un repère de vérification, mais ne permettent pas d'identifier à eux seuls l'accord d'entreprise ni l'organisation prévue au contrat individuel.

- À défaut d'accord applicable fixant un autre taux, le Code du travail prévoit 25 % pour les huit premières heures supplémentaires et 50 % pour les suivantes. La règle se rattache à la durée légale hebdomadaire, normalement 35 h, et non automatiquement à l'horaire contractuel de 37 h 30. L'application doit donc distinguer le seuil personnel de comparaison retenu ici (37 h 30) du seuil légal ou conventionnel qui ne peut être confirmé sans les documents de l'emploi. Sources : [Code du travail, article L. 3121-36](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033020341/) et [Service-Public, durée du travail](https://www.service-public.fr/particuliers/vosdroits/F1911).
- Pour les heures supplémentaires, la CCN des commerces de gros contient des dispositions d'aménagement du temps de travail et reconnaît l'existence d'accords d'entreprise antérieurs; l'article 25.7 trouvé dans le texte traite surtout du contingent annuel, pas du contrat individuel de 37 h 30. En l'absence d'un accord applicable fixant un autre taux, le repère vérifié reste donc le taux légal supplétif indiqué à l'article L. 3121-36. Source : [Légifrance, CCN commerces de gros, article 25.7](https://www.legifrance.gouv.fr/conv_coll/article/KALIARTI000043191902).
- Pour les jours fériés, l'article 45 de cette CCN prévoit, lors d'un travail exceptionnel obligatoire, soit une rémunération complémentaire de 100 % du salaire, soit un jour de congé compensatoire payé. Cela correspond à un paiement total de 200 % dans la première option. Pour les salariés travaillant habituellement les jours fériés, l'article indique une majoration de 10 %. Le réglage à 200 % demandé doit donc rester un choix individuel, pas une règle universelle appliquée sans condition. Source : [Légifrance, CCN commerces de gros, article 45](https://www.legifrance.gouv.fr/conv_coll/article/KALIARTI000005836417).
- Pour le 1er mai, le Code du travail prévoit, dans les établissements qui ne peuvent interrompre leur activité, une indemnité égale au salaire correspondant au travail effectué, en plus de celui-ci. Source : [Code du travail, article L. 3133-6](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033020878/).
- L'article 46 de la CCN IDCC 573 prévoit aussi des règles propres au travail du dimanche (notamment 10 % pour le travail habituel et une majoration plus repos pour certains dimanches exceptionnels). Pour le besoin de comparaison défini par l'utilisateur, le taux par défaut du dimanche est néanmoins fixé à 200 %, modifiable indépendamment dans l'application. Source : [Légifrance, CCN commerces de gros, article 46](https://www.legifrance.gouv.fr/conv_coll/id/KALITEXT000005673619).

La préférence déjà validée pour l'application reste de ne pas cumuler les majorations sur une même heure. Le résultat doit être présenté comme un relevé de comparaison officieux, sans prétendre certifier la paie ou remplacer l'accord applicable.

## Règle de conduite

Chaque étape de réalisation nécessite une validation explicite distincte de l’utilisateur. La validation de v0.2.0 n’autorise pas les étapes fonctionnelles suivantes.
