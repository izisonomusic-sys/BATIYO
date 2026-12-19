# BATIYO — préparation PayDunya SoftPay LIVE

Le parcours d'abonnement utilise la fonction Supabase `payment-router`. Elle crée une facture PayDunya puis déclenche le point d'entrée SoftPay correspondant au pays et à l'opérateur. Le client reste sur BATIYO pour le suivi; une éventuelle URL opérateur n'est affichée que si l'API en retourne une.

## Secrets à ajouter dans Supabase > Edge Functions > Secrets

Ajouter ces trois variables avec les valeurs de production générées depuis le compte PayDunya Business:

- `PAYDUNYA_MASTER_KEY`
- `PAYDUNYA_PRIVATE_KEY` (clé privée LIVE)
- `PAYDUNYA_TOKEN`

Ne jamais placer ces clés dans le navigateur, dans le dépôt GitHub, dans Render, ni dans un fichier .env commité.

## URLs

- Création de facture LIVE: `https://app.paydunya.com/api/v1/checkout-invoice/create`
- SoftPay LIVE: `https://app.paydunya.com/api/v1/softpay/{operateur}`
- Webhook BATIYO: `https://vrqwvynujpimgamrcllj.supabase.co/functions/v1/paydunya-webhook`

Configurer cette URL comme URL IPN/callback côté PayDunya si le tableau de bord marchand le demande. La fonction vérifie le hash SHA-512 calculé à partir de la Master Key avant de modifier un abonnement.

## Opérateurs intégrés

Togo: T-Money, Moov Togo.
Bénin: Moov, MTN, Celtiis Cash.
Côte d'Ivoire: MTN, Moov, Wave, Orange Money (OTP), Djamo.
Sénégal: Free Money, Expresso, Wave, Orange Money, Djamo.
Burkina Faso: Moov, Orange Money (OTP).
Mali: Orange Money, Moov.

Les moyens disponibles restent soumis à l'activation effective du compte marchand PayDunya et aux restrictions pays/opérateur du prestataire.

## Vérifications avant le premier paiement live

1. Ajouter les trois secrets de production.
2. Vérifier que le compte marchand PayDunya est activé en production pour les pays et opérateurs souhaités.
3. Vérifier/configurer l'URL IPN.
4. Effectuer un premier paiement réel de faible montant et confirmer que le webhook passe l'abonnement de `pending` à `active`.
5. Vérifier un échec/annulation et la mise à jour des tentatives.

Aucun paiement réel ne doit être tenté tant que les secrets et l'activation du compte marchand ne sont pas confirmés.
