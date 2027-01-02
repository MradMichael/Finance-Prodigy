import type { LegalWords } from "./text";

/** The legal pages in French (lib/legal/text.ts). */
export const LEGAL_FR: LegalWords = {
  back: "Retour",
  updated: (day) => `Dernière mise à jour : ${day}`,
  englishDecides: "Ceci est une traduction. En cas de différence, c’est la version anglaise qui compte.",
  readEnglish: "Lire la version anglaise",
  readTranslation: "Revenir au français",
  pages: {
    privacy: {
      title: "Politique de confidentialité",
      sections: [
        { title: "De quoi parle cette page", body: [
          "Cette politique explique ce qu’ESSA recueille, comment c’est protégé, et ce que cela devient si vous supprimez votre compte.",
        ] },
        { title: "Ce que nous recueillons", body: [
          "**Informations du compte :** votre nom, votre adresse e-mail et une empreinte de votre mot de passe, jamais le mot de passe lui-même. Pour vous dire si une adresse a déjà une sauvegarde, ESSA envoie cette adresse, et rien d’autre, à notre serveur. Cela se passe sur la page de création de compte pendant que vous écrivez, quand vous finissez de créer le compte, quand ESSA vous pose la question de la sauvegarde, et sur votre aperçu quand cet appareil n’a aucune trace d’une sauvegarde. Notre serveur répond seulement oui ou non ; il n’enregistre pas l’adresse et ne l’écrit pas dans ses journaux.",
          "**Données financières :** opérations, objectifs, dettes, paiements récurrents, voyages, devises et taux de change que vous notez, et tout ce que vous saisissez d’autre, y compris vos notes, comme l’explication demandée quand vous marquez un écart de solde comme expliqué. **Certaines opérations sont écrites par ESSA et non par vous** : quand vous confirmez ce que contient vraiment votre filet de sécurité ou une dette, ou changez ce qu’un objectif a épargné, et que cela diffère du chiffre d’ESSA, l’écart est noté comme une correction dans votre liste d’opérations, visible et réversible, au lieu d’un chiffre qui change en silence. ESSA ne va pas chercher les taux de change : les seuls taux enregistrés sont ceux que vous saisissez. Tout cela est chiffré (AES-256-GCM) et enregistré dans le stockage local de votre propre navigateur. Ce n’est copié sur nos serveurs que si vous activez la sauvegarde : voir le paragraphe suivant.",
          "**Sauvegarde synchronisée : désactivée tant que vous ne l’activez pas.** Si vous activez la sauvegarde automatique (dans Profil, ou quand ESSA vous le demande la première fois), une copie de vos données est envoyée à notre base de données (hébergée actuellement chez Neon/Postgres) quelques secondes après chaque changement, pour que vous puissiez vous connecter et la restaurer sur un autre appareil. Quand la sauvegarde est activée, chacun de vos appareils récupère aussi la copie quand vous ouvrez ESSA ou y revenez, et la combine avec ce qu’il a déjà. Quand deux de vos appareils changent la même chose avant de se synchroniser, ESSA garde une courte note de ce qui a été gardé et de ce que l’autre appareil avait, pendant 30 jours, dans la copie du serveur aussi si la sauvegarde est activée, pour que chaque appareil puisse vous le dire une fois. Quand la sauvegarde est désactivée, rien n’est envoyé automatiquement. En la désactivant, vous pouvez supprimer la copie du serveur ou la garder. Si vous la supprimez, ou n’en avez jamais eu, vous ne pouvez pas vous connecter sur un autre appareil, et votre code de récupération ne marche que sur cet appareil. Si vous la gardez, elle reste sur notre serveur, cet appareil ne la met plus à jour automatiquement, et vous pouvez toujours vous connecter sur un autre appareil avec votre mot de passe. Créer un nouveau code de récupération vérifie toujours d’abord auprès de notre serveur, même sauvegarde désactivée : cette vérification envoie votre adresse e-mail et un jeton de synchronisation tiré de votre mot de passe, et n’envoie aucune donnée. Remplacer le code de récupération d’une copie du serveur envoie aussi des jetons tirés de vos codes actuel et nouveau, jamais les codes eux-mêmes. **Jusqu’au 28 septembre 2026, la sauvegarde était automatique pour tous les comptes connectés, et des versions précédentes de cette page disaient à tort le contraire ; les comptes déjà sauvegardés sont interrogés à la prochaine ouverture d’ESSA : garder la sauvegarde, la supprimer, ou garder la copie existante sans la mettre à jour.** Si vous utilisez ESSA sur plusieurs appareils, désactiver la sauvegarde sur l’un n’arrête pas encore un autre où vous l’avez activée ; désactivez-la sur chacun. **Cette copie sur le serveur est chiffrée sur votre appareil avant d’être envoyée**, avec une clé de sauvegarde que seuls votre mot de passe ou votre code de récupération ouvrent : notre serveur ne peut donc pas la lire. Une copie est chiffrée dès qu’un appareil connaît les deux : pour un compte créé avant ce changement, cela arrive quand vous vous connectez avec votre mot de passe puis touchez Créer un nouveau code de récupération dans Profil ; d’ici là, la copie reste lisible, protégée par les contrôles d’accès de la base de données, par TLS pendant le transport et par le jeton de synchronisation tiré de votre mot de passe. Un appareil sans connexion depuis le changement arrête de sauvegarder jusqu’à ce que vous vous y reconnectiez.",
        ] },
        { title: "Confirmer votre adresse e-mail", body: [
          "Quand vous créez un compte, commencez une sauvegarde ou le demandez dans Profil, ESSA vous envoie par e-mail un code à six chiffres, pour vérifier que l’adresse est bien la vôtre. **C’est Google qui envoie cet e-mail pour nous**, depuis une adresse Gmail réservée à ESSA. Google reçoit votre adresse e-mail et le code et, si vous utilisez ESSA en français ou en arabe, laquelle des deux langues, et rien d’autre sur vous. Une copie du message reste dans ce compte Gmail jusqu’à ce que nous la supprimions.",
          "Pour empêcher quelqu’un d’inonder une boîte de réception ou de deviner un code, notre base de données compte les codes envoyés et les essais ratés. Votre adresse e-mail et votre adresse internet n’y sont enregistrées que sous forme de codes faits avec une clé secrète, et les six chiffres n’y sont pas du tout. Ces comptages ne servent plus après deux jours, et sont supprimés la prochaine fois que quelqu’un demande un code. Si vous avez une sauvegarde, la base de données garde aussi le fait que votre adresse a été confirmée, jusqu’à la suppression de cette sauvegarde.",
        ] },
        { title: "L’application Android", body: [
          "L’application Android d’ESSA fonctionne de la même façon. Quand cette page parle de votre navigateur, cela vaut aussi pour l’application : vos données sont gardées sur votre téléphone, chiffrées comme dans un navigateur, et ESSA demande à Android de les laisser hors des sauvegardes et des transferts du téléphone.",
          "**L’ouverture par empreinte ou visage** est désactivée tant que vous ne l’activez pas. Votre téléphone garde alors les clés qui ouvrent vos données, avec votre nom et votre adresse e-mail, dans son propre stockage sécurisé, et ne les donne à ESSA qu’après vous avoir reconnu. ESSA ne voit jamais votre empreinte ni votre visage. Désactiver cette option, se déconnecter, changer de mot de passe ou supprimer votre compte sur ce téléphone efface ce qui avait été gardé.",
          "**Les rappels** sont désactivés tant que vous ne les activez pas. Votre téléphone les programme et les affiche tout seul, et rien à leur sujet n’est envoyé à notre serveur. Le rappel d’une facture montre son nom à l’écran, jamais son montant.",
        ] },
        { title: "Comment c’est protégé", body: [
          "La clé qui chiffre vos données est aléatoire. Il y a une exception : l’appareil où un compte a été créé avant le 4 juillet 2026. Sa clé était tirée du mot de passe, jusqu’à ce que vous touchiez Remplacer la clé dans Profil ou que vous y réinitialisiez votre mot de passe avec votre code de récupération. La clé est verrouillée de deux façons (une fois par votre mot de passe, une fois par un code de récupération affiché une seule fois à la création du compte), et chacune suffit à l’ouvrir. Cela protège la copie de votre navigateur ; voir plus haut, à propos de la sauvegarde, comment la copie du serveur est chiffrée si vous l’utilisez.",
          "**Il n’y a pas de réinitialisation du mot de passe par e-mail.** Si vous perdez à la fois votre mot de passe et votre code de récupération, ni nous ni personne d’autre ne peut récupérer les données de votre compte. C’est une conséquence directe du chiffrement, pas une limite d’assistance que nous pourrions lever.",
        ] },
        { title: "Ce que nous ne faisons pas", body: [[
          "Nous ne nous connectons pas à votre banque ni à aucun compte financier tiers.",
          "Nous ne vendons pas vos données et ne les partageons pas au-delà des entreprises qui font fonctionner une partie d’ESSA pour nous, comme celles que cette page nomme.",
          "Nous n’affichons pas de publicité et n’utilisons pas de scripts tiers de suivi ou de mesure.",
        ]] },
        { title: "Mesures internes", body: [
          "La synchronisation écrivait **auparavant** aussi une copie décomposée (opérations classées, dates, comptes) dans un entrepôt d’analyse interne, prévu pour de futures fonctions capables de chercher des tendances dans vos propres données. **Cela s’est arrêté en septembre 2026 : plus aucune copie décomposée n’est écrite.** Ces copies n’ont jamais été partagées à l’extérieur et rien dans l’application ne les a jamais relues. Nous les avons depuis presque toutes retirées de notre base de données active, y compris chaque copie que la suppression d’un compte ne pouvait pas atteindre. Celles qui restent appartiennent à des comptes qui ont toujours leur sauvegarde, et supprimer le compte les retire en même temps. Juste avant ce retrait, nous avons gardé une archive unique de notre base de données. Supprimer votre compte ne l’atteint pas ; nous la gardons jusqu’au 11 janvier 2027, puis nous la supprimons.",
          "À part cela, Profil → Aider à améliorer ESSA est un réglage **activé par défaut, mais que vous pouvez vraiment désactiver**, qui envoie à notre propre serveur des comptes anonymes pour quelques actions précises (comme finir une étape de démarrage), sans outil de mesure tiers, sans identité, et jamais vos données financières. L’activer ou le désactiver prend effet tout de suite.",
        ] },
        { title: "Rapports de sécurité", body: [
          "Si la politique de sécurité d’ESSA bloque, ou bloquerait, un élément d’une page, votre navigateur peut envoyer un court rapport à notre propre serveur. Le rapport ne contient rien qui vous identifie et jamais vos données financières : nous notons seulement quelle page d’ESSA c’était et ce qui a été bloqué, réduit au site d’où cela venait ou à un mot comme « inline ».",
        ] },
        { title: "Rapports d’erreur", body: [
          "Si un problème survient dans ESSA sur votre appareil, votre navigateur peut envoyer un court rapport à notre propre serveur pour que nous puissions le corriger. Il ne contient rien qui vous identifie, et jamais vos données financières ni votre adresse e-mail : nous notons seulement quelle page d’ESSA c’était, le type d’erreur et l’endroit du code d’ESSA où elle s’est produite, les nombres et les adresses étant retirés de son message. ESSA n’enregistre pas votre adresse IP avec.",
        ] },
        { title: "Textes en français et en arabe", body: [
          "Quand vous utilisez ESSA en français ou en arabe, il demande de temps en temps à notre propre serveur s’il y a des corrections de ses textes. La demande dit quelle langue, et rien sur vous ni vos données. En anglais, rien n’est demandé.",
        ] },
        { title: "Les journaux de notre serveur, et leur durée", body: [
          "Notre serveur écrit une courte ligne quand, par exemple, il refuse une connexion ou une sauvegarde, ou quand un code de récupération est remplacé : l’heure, ce qui s’est passé, et ce que votre navigateur ou votre téléphone dit être. Il n’y écrit pas votre adresse e-mail ; il y écrit tout au plus un code qui la remplace. Quand quelque chose échoue sur le serveur lui-même, il note l’erreur technique.",
          "Ces lignes, les rapports de sécurité et d’erreur ci-dessus et les comptes anonymes vont tous dans un seul journal. **Render, l’entreprise qui fait fonctionner notre serveur, garde ce journal 7 jours.**",
          "Pour empêcher quelqu’un de deviner un mot de passe, notre base de données compte aussi les essais ratés pour un compte qui a une sauvegarde, et note les adresses internet qui s’y sont connectées récemment, pour que les essais ratés d’une autre personne ne vous bloquent pas. Les e-mails et les adresses n’y sont enregistrés que sous forme de codes faits avec une clé secrète, jamais tels quels. Les essais ratés sont gardés environ un jour et les adresses environ 30 jours, et supprimer votre compte les retire.",
        ] },
        { title: "Supprimer vos données", body: [
          "Profil → Zone sensible → Supprimer le compte retire immédiatement votre compte et vos données financières de votre navigateur.",
          "**Si la sauvegarde a déjà été activée pour votre compte**, y compris automatiquement avant le 28 septembre 2026, supprimer votre compte retire aussi cette copie (et tout ce qui en est tiré) de notre serveur, automatiquement et dans la mesure du possible. Si vous êtes hors ligne au moment de supprimer, ou si le serveur est injoignable, cette partie ne se fera pas. Écrivez-nous et nous la retirerons à la main. L’archive unique décrite dans Mesures internes n’est pas atteinte ; elle est supprimée le 11 janvier 2027.",
          "**Huit autres copies de notre base de données ne sont pas atteintes non plus.** Nous les avons faites entre le 12 et le 26 décembre 2026, avant de mettre ESSA à jour, pour pouvoir revenir en arrière si une mise à jour se passait mal. Chacune contient les sauvegardes présentes sur notre serveur au moment où elle a été faite, et une sauvegarde qui n’était pas encore chiffrée sur votre appareil peut encore y être lue. Un compte créé après le 26 décembre 2026 n’est dans aucune d’elles. Nous n’avons pas fixé le jour où nous les supprimerons ; quand ce sera fait, cette page le dira.",
          "Quand vous supprimez un élément, ou effacez toutes les données, ESSA garde une courte trace de cette suppression : sa clé interne (pour une catégorie à vous, son nom en minuscules) et le moment, ainsi que le moment où vous avez effacé toutes les données pour la dernière fois, pour que vos autres appareils le retirent aussi. Une opération supprimée est gardée en entier jusqu’à 30 jours, pour que vous puissiez la restaurer dans Récemment supprimés, ou la retirer tout de suite avec Supprimer définitivement ; après cela, à la prochaine ouverture d’ESSA, seuls sa date, sa devise et son type de budget restent avec cette trace. Un objectif, une dette, un paiement récurrent, un voyage, un bien, un solde suivi ou un prêt supprimé est gardé en entier jusqu’à 30 jours au même endroit, et il n’en reste ensuite que cette trace. Ces traces sont enregistrées avec le reste de vos données, dans la copie du serveur aussi si la sauvegarde est activée, et sont gardées jusqu’à ce que vous supprimiez votre compte, ce qui les retire.",
        ] },
        { title: "Emporter vos données", body: [
          "Profil → Télécharger mes données exporte toutes vos données (opérations, objectifs, dettes, paiements récurrents, réglages) dans un fichier JSON, à tout moment et sans restriction. Il ne laisse de côté que ce que vous avez supprimé, et les petites traces que chaque appareil garde pour combiner les copies et ne vous parler d’un changement qu’une fois, qui ne sont pas vos données. À garder, à déplacer ailleurs ou à sauvegarder vous-même.",
        ] },
        { title: "Vie privée des enfants", body: [
          "ESSA n’est pas destiné aux moins de 16 ans. Nous ne recueillons pas sciemment de données sur des enfants.",
        ] },
        { title: "Changements de cette politique", body: [
          "Si cette politique change de façon importante, nous mettrons à jour la date en haut de cette page.",
        ] },
        { title: "Contact", body: [
          "Pour une question sur cette politique ou une demande de suppression de données : [mmrad1998@gmail.com](mailto:mmrad1998@gmail.com)",
        ] },
      ],
    },
    terms: {
      title: "Conditions d’utilisation",
      sections: [
        { title: "Acceptation", body: [
          "En créant un compte, vous acceptez ces conditions et la [Politique de confidentialité](/privacy). Si vous n’êtes pas d’accord, n’utilisez pas ESSA.",
        ] },
        { title: "Ce qu’est ESSA", body: [
          "ESSA est un outil personnel de budget et de suivi financier. Vos données financières sont enregistrées chiffrées dans votre propre navigateur, ou sur votre téléphone dans l’application Android ; une sauvegarde facultative les copie dans notre base de données si vous l’activez.",
        ] },
        { title: "Âge requis", body: ["Il faut avoir au moins 16 ans pour créer un compte."] },
        { title: "Ce ne sont pas des conseils financiers", body: [
          "ESSA vous montre un score, des alertes de rythme de budget, des projections de remboursement de dettes et d’autres suggestions à partir des chiffres que vous saisissez. **Rien de tout cela n’est un conseil professionnel en matière financière, fiscale ou juridique** : c’est indicatif, fondé sur des règles simples et sur les données que vous avez données, et cela peut être faux (une projection ne vaut que ce que valent ses chiffres). Prenez vos propres décisions financières, et parlez à un professionnel agréé pour tout ce qui compte vraiment pour vos finances.",
        ] },
        { title: "Votre compte et votre code de récupération", body: [
          "Vous êtes responsable de la sécurité de votre mot de passe et de votre code de récupération. Il n’y a pas de réinitialisation du mot de passe par e-mail. Si vous perdez les deux, ni nous ni personne d’autre ne peut récupérer vos données. Voir la [Politique de confidentialité](/privacy) pour comprendre le chiffrement derrière cela.",
        ] },
        { title: "Utilisation acceptable", body: [[
          "N’essayez pas d’accéder au compte de quelqu’un d’autre ni de contourner l’authentification.",
          "N’abusez pas du service, ne l’inondez pas et n’essayez pas de le saturer (son API comprise).",
          "N’utilisez ESSA pour rien d’illégal.",
        ]] },
        { title: "Disponibilité du service", body: [
          "ESSA est fourni « tel quel », sans garantie d’aucune sorte. Nous ne garantissons pas une disponibilité sans interruption, et nous pouvons changer ou arrêter des fonctions à tout moment.",
        ] },
        { title: "Limitation de responsabilité", body: [
          "Dans toute la mesure permise par la loi, ESSA et la personne qui l’exploite ne sont pas responsables des dommages indirects, accessoires ou consécutifs liés à votre utilisation du service, y compris des décisions financières prises à partir des informations affichées.",
        ] },
        { title: "Fin du compte", body: [
          "Vous pouvez supprimer votre compte à tout moment depuis Profil → Zone sensible. Nous pouvons suspendre ou fermer les comptes qui ne respectent pas ces conditions.",
        ] },
        { title: "Changements de ces conditions", body: ["Si ces conditions changent de façon importante, nous mettrons à jour la date en haut de cette page."] },
        { title: "Droit applicable", body: ["Ces conditions sont régies par le droit libanais."] },
        { title: "Contact", body: ["Pour une question sur ces conditions : [mmrad1998@gmail.com](mailto:mmrad1998@gmail.com)"] },
      ],
    },
    security: {
      title: "Comment ESSA protège vraiment vos données",
      intro: "Écrit simplement, y compris les parties moins impressionnantes que « tout est chiffré ». Voir la [Politique de confidentialité](/privacy) pour la version officielle.",
      sections: [
        { title: "Stockage local : chiffré, et voici comment", body: [
          "Une clé de chiffrement aléatoire de 256 bits (la DEK) protège vos données sur chaque appareil. Sur l’appareil où un compte est créé, une seule DEK est générée et verrouillée de deux façons séparées : une fois par une clé tirée de votre mot de passe (PBKDF2, 600 000 tours), une fois par une clé tirée d’un code de récupération affiché une seule fois à la création du compte (PBKDF2, 120 000 tours ; le code est aléatoire, il en faut donc moins). L’un ou l’autre ouvre la clé de cet appareil. Pour un compte créé avant ce changement, le verrou du mot de passe passe à 600 000 tours à votre prochaine connexion avec votre mot de passe sur cet appareil. Un second appareil qui récupère vos données génère de la même façon sa propre clé, indépendante, au lieu de reprendre celle du premier. Vos données financières elles-mêmes sont chiffrées avec la clé de l’appareil utilisé, en AES-256-GCM, avant d’être écrites dans le stockage local de votre navigateur.",
          "Les comptes créés avant le 4 juillet 2026 ont commencé autrement. Sur l’appareil où un tel compte a été créé, la DEK était tirée du mot de passe (PBKDF2, 120 000 tours), et changer le mot de passe ne la changeait pas. ESSA la remplace par une clé aléatoire quand vous touchez Remplacer la clé dans Profil, ou quand vous y réinitialisez votre mot de passe avec votre code de récupération. D’ici là, quelqu’un qui aurait copié le stockage de cet appareil pourrait essayer des mots de passe, anciens compris, sur les données elles-mêmes.",
          "C’est la raison d’être du code de récupération : oublier votre mot de passe ne veut pas dire perdre vos données, tant que vous avez gardé le code. Quand la sauvegarde est activée, il marche depuis n’importe quel appareil, pas seulement celui où vous l’avez obtenu ; quand elle est désactivée, il ne marche que sur cet appareil, car vos données n’existent nulle part ailleurs. Mais cela veut aussi dire qu’il n’y a pas de porte dérobée : **si vous perdez à la fois votre mot de passe et votre code de récupération, personne, nous compris, ne peut récupérer les données de ce compte.** C’est la contrepartie d’un vrai chiffrement, pas une politique d’assistance que nous aurions choisie.",
        ] },
        { title: "Sauvegarde : chiffrée avant de quitter votre appareil", body: [
          "Si vous activez la sauvegarde automatique, une copie de vos données est envoyée à notre serveur pour que vous puissiez la restaurer sur un autre appareil. **Cette copie est chiffrée sur votre appareil avant d’être envoyée** (AES-256-GCM), avec une clé de sauvegarde à elle. La clé de sauvegarde est verrouillée deux fois, une fois par votre mot de passe et une fois par votre code de récupération, chacun renforcé par 600 000 tours de PBKDF2 : l’un ou l’autre l’ouvre sur un nouvel appareil. Notre serveur enregistre la copie chiffrée telle qu’elle arrive et ne peut pas la lire.",
          "Deux limites sont à connaître. Une copie n’est chiffrée que lorsqu’un appareil connaît à la fois votre mot de passe et votre code de récupération : pour un compte créé avant ce changement, cela arrive quand vous vous connectez avec votre mot de passe puis touchez Créer un nouveau code de récupération dans Profil ; d’ici là, la copie reste lisible comme avant. Et un appareil sans connexion depuis le changement arrête de sauvegarder jusqu’à ce que vous vous y reconnectiez, pour qu’il ne puisse pas remplacer la copie chiffrée par une copie lisible. Récupérer la copie demande aussi toujours un jeton tiré de votre mot de passe ou de votre code de récupération, et tous les échanges passent par TLS. Nous ne recevons jamais votre mot de passe ni votre code de récupération eux-mêmes.",
        ] },
        { title: "Ce que nous ne faisons pas", body: [[
          "Pas de lien avec votre banque ni aucun compte financier tiers : rien à pirater de ce côté, puisque cela n’existe pas.",
          "Pas de publicité, pas de scripts tiers de mesure ou de suivi.",
          "Pas de vente de vos données, et pas de partage au-delà des entreprises qui font fonctionner une partie d’ESSA pour nous.",
        ]] },
        { title: "Le panneau d’administration n’est pas une porte dérobée vers votre compte", body: [
          "Un panneau de diagnostic interne existe à l’adresse `/admin`, accessible à tout compte connecté : il n’est pas exclu de la version publiée, car le réserver à un seul compte n’aurait été qu’une vérification dans ce même code public, pas une vraie barrière. Il ne pourrait de toute façon pas montrer vos données financières : il ne voit que les informations de compte (e-mail, date de création) du navigateur où il est ouvert, jamais le contenu chiffré de votre stockage local, et rien de ce qu’il montre ne concerne un autre utilisateur.",
        ] },
        { title: "Questions", body: [
          "Si quelque chose ici ne vous semble pas clair, ou si vous voulez plus de détails avant de nous confier de vraies données financières, demandez : [mmrad1998@gmail.com](mailto:mmrad1998@gmail.com). Voir aussi la [Politique de confidentialité](/privacy) et les [Conditions d’utilisation](/terms).",
        ] },
      ],
    },
    deletion: {
      title: "Supprimer votre compte ESSA",
      intro: "Vous pouvez supprimer votre compte ESSA et ses données à tout moment, avec ou sans l’application.",
      sections: [
        { title: "Dans ESSA", body: [
          "Dans ESSA, sur votre téléphone ou sur le site, ouvrez Profil, puis Zone sensible, puis Supprimer le compte. Cela retire tout de suite votre compte et vos données financières de cet appareil, et la copie de sauvegarde de notre serveur s’il y en a une.",
        ] },
        { title: "Sans l’application", body: [
          "Si la sauvegarde était activée pour votre compte, vous pouvez faire la même chose sans l’application : connectez-vous sur le site d’ESSA avec les mêmes e-mail et mot de passe, puis ouvrez Profil, puis Zone sensible, puis Supprimer le compte. Se connecter amène d’abord vos données dans ce navigateur, et supprimer le compte les retire de là et de notre serveur.",
        ] },
        { title: "Par e-mail", body: [
          "Si vous ne pouvez pas vous connecter, écrivez-nous depuis l’adresse que vous utilisez pour ESSA et demandez la suppression de votre compte. Nous retirerons à la main la copie de notre serveur et répondrons quand ce sera fait.",
          "[Nous écrire pour supprimer votre compte](mailto:mmrad1998@gmail.com?subject=Delete%20my%20ESSA%20account)",
        ] },
        { title: "Ce qui est supprimé", body: [
          "La suppression retire votre compte, vos opérations, objectifs, dettes, paiements récurrents et réglages, et la copie de sauvegarde de notre serveur avec les traces d’éléments supprimés qu’elle contient.",
          "Une copie sur un appareil où vous n’avez pas supprimé le compte reste sur cet appareil, où nous ne pouvons pas l’atteindre, jusqu’à ce que vous y supprimiez le compte ou désinstalliez l’application. Les copies plus anciennes de notre base de données, faites jusqu’au 26 décembre 2026, ne sont pas atteintes non plus ; la Politique de confidentialité dit ce qu’elles sont et combien de temps nous les gardons. Voir la [Politique de confidentialité](/privacy).",
        ] },
      ],
    },
  },
};
