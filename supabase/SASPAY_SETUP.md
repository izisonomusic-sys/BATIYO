# BATIYO — Configuration SASPay SoftPay direct

SASPay est le fournisseur utilisé pour les **abonnements BATIYO Pro uniquement**. Le parcours utilise le SoftPay direct : le client reste dans BATIYO, sélectionne son pays et son réseau, saisit son nom, son e-mail et son numéro. SASPay pousse la demande Mobile Money sur son téléphone lorsqu'une route push est disponible. Le client confirme sur USSD ou dans la notification de l'opérateur.

Les paiements des factures entre artisans et clients restent enregistrés manuellement.

## Flux

1. Le frontend appelle la fonction Supabase `payment-router` avec le plan, le pays, le code réseau, le nom, l'e-mail et le numéro.
2. `payment-router` crée l'abonnement et une tentative de paiement idempotente.
3. Le serveur appelle `POST /api/v1/payments/softpay/` avec la clé secrète SASPay.
4. Si `checkout_url` est vide et que la réponse est `PENDING`, l'invitation est envoyée au téléphone. BATIYO ne redirige pas le client.
5. Si SASPay renvoie un `checkout_url`, BATIYO ne redirige pas : il refuse ce réseau pour ce parcours et demande au client d'en choisir un autre.
6. Le webhook signé `saspay-webhook` re-vérifie la transaction auprès de SASPay, puis active l'abonnement uniquement si le statut est `SUCCESS`, la devise `XOF` et le montant correspond exactement au plan.
7. Le bouton « Vérifier mon paiement » appelle aussi `payment-status` pour contrôler le résultat après validation sur le téléphone.

## Réseaux XOF proposés dans le formulaire

Le formulaire propose les codes SoftPay de la documentation SasPay : Togo (`moov_tg`, `togocel`), Bénin (`celtiis_bj`, `moov_bj`, `mtn_bj`), Côte d'Ivoire (`moov_ci`, `mtn_ci`), Burkina Faso (`moov_bf`), Mali (`mobi_cash_ml`, `moov_ml`), Sénégal (`freemoney_sn`, `wizall_sn`) et Niger (`airtel_ne`). Le fournisseur peut modifier l'état actif des réseaux : le serveur renvoie l'erreur opérateur si un code n'est plus actif. Les réseaux connus pour retourner couramment un checkout hébergé ne sont pas proposés.

## Secrets Supabase requis

Dans **Supabase → Edge Functions → Secrets**, ajouter :

- `SASPAY_SECRET_KEY` — clé marchand avec le scope **Payin**. Utiliser `sk_test_...` pour Sandbox ou `sk_live_...` pour la production.
- `SASPAY_WEBHOOK_SECRET` — Signing secret du webhook SasPay.

La fonction sélectionne l'URL API selon le préfixe de la clé :

- Sandbox : `https://sandbox-api.saspay.me/api/v1`
- Production : `https://api.saspay.me/api/v1`

Ne jamais placer les clés dans le navigateur, GitHub ou un fichier public. Ne les envoyez pas non plus dans une conversation.

## Webhook

Configurer cette URL dans le tableau de bord SasPay :

```
https://vrqwvynujpimgamrcllj.supabase.co/functions/v1/saspay-webhook
```

Activer les événements :

- `transaction.success`
- `transaction.failed`
- `transaction.cancelled`

Copier le Signing secret dans `SASPAY_WEBHOOK_SECRET`. Le webhook accepte `webhook.test` sans modifier de paiement.

## Sécurité et anti-doublon

- La clé API reste exclusivement dans Supabase Edge Functions.
- Chaque demande de paiement possède une clé `Idempotency-Key` persistée en base. Un retry réseau de cette même demande ne doit pas créer un second push.
- Les paiements sont vérifiés avec `GET /payments/{payment_id}/verify/`.
- Le webhook est validé par HMAC-SHA256 sur le corps brut et l'horodatage (tolérance de cinq minutes).
- L'activation exige le statut `SUCCESS`, la devise `XOF`, le montant exact du plan et le marqueur d'abonnement contenu dans la description.
- Aucun retour navigateur, SMS ou simple statut `PENDING` ne suffit à activer l'abonnement.

## PayDunya et Moneroo

PayDunya est désactivé pour les nouvelles souscriptions. Moneroo reste pris en charge uniquement pour vérifier les anciens abonnements déjà créés. Le parcours d'encaissement des nouveaux abonnements utilise SASPay SoftPay direct.
