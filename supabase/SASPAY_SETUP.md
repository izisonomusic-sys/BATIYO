# BATIYO — Configuration SASPay

SASPay est le fournisseur de paiement utilisé pour les **abonnements BATIYO Pro uniquement**. Les paiements des factures entre artisans et clients restent enregistrés manuellement dans BATIYO.

## Flux technique

1. Le frontend appelle la fonction Supabase \`payment-router\` avec le plan, le nom et l'adresse e-mail.
2. \`payment-router\` crée la demande d'abonnement dans \`business_subscriptions\` et une tentative dans \`subscription_payment_attempts\`.
3. La fonction crée une session via \`POST /api/v1/checkout-sessions/\` et renvoie le lien \`checkout_url\`.
4. Le client choisit son pays et son moyen de paiement sur la page hébergée SASPay.
5. Le webhook signé \`saspay-webhook\` vérifie la transaction côté SASPay avant d'activer l'abonnement.
6. Au retour vers BATIYO, \`payment-status\` peut aussi vérifier le statut de la session et du paiement.

Les montants envoyés sont des chaînes décimales en XOF. L'accès Pro n'est jamais activé sur la seule base de la redirection du navigateur.

## Secrets Supabase à ajouter

Dans **Supabase → Edge Functions → Secrets**, ajouter uniquement lorsque les clés SASPay sont disponibles :

- \`SASPAY_SECRET_KEY\` — clé marchand avec le droit **Payin**. Utiliser \`sk_test_...\` pour les essais Sandbox, puis \`sk_live_...\` en production.
- \`SASPAY_WEBHOOK_SECRET\` — valeur de signature du webhook, copiée depuis SASPay (Webhooks → Signing secret).

La fonction choisit automatiquement l'URL Sandbox ou Production selon le préfixe de la clé API :

- Sandbox : \`https://sandbox-api.saspay.me/api/v1\`
- Production : \`https://api.saspay.me/api/v1\`

Ne jamais mettre ces clés dans le navigateur, dans GitHub ou dans un fichier public. Ne les envoyer pas non plus dans une conversation.

## Webhook à configurer dans le tableau de bord SASPay

Créer un webhook pointant vers :

\`\`\`
https://vrqwvynujpimgamrcllj.supabase.co/functions/v1/saspay-webhook
\`\`\`

S'abonner au minimum aux événements :

- \`transaction.success\`
- \`transaction.failed\`
- \`transaction.cancelled\`

Copier le **Signing secret** fourni par SASPay dans le secret Supabase \`SASPAY_WEBHOOK_SECRET\`. Si le secret est régénéré dans SASPay, mettre immédiatement à jour la valeur Supabase.

L'événement \`webhook.test\` permet de vérifier l'URL sans modifier un abonnement.

## Contrôles de sécurité

- La clé API SASPay est utilisée uniquement côté serveur dans les Edge Functions.
- Les événements de paiement sont validés avec HMAC-SHA256 sur le corps brut et un horodatage de 5 minutes maximum.
- Chaque transaction est re-vérifiée auprès de SASPay.
- L'activation exige le statut \`SUCCESS\`, la devise \`XOF\`, le montant exact du plan et l'identifiant d'abonnement présent dans la description de la transaction.
- Le endpoint de création de checkout n'accepte pas \`Idempotency-Key\`. BATIYO bloque donc les nouvelles demandes pendant qu'une tentative reste en attente et ne relance pas automatiquement une création après un timeout.

## PayDunya

PayDunya est désactivé pour les nouveaux abonnements. Son ancienne fonction de démarrage renvoie HTTP 410. L'ancien webhook reste conservé temporairement afin de ne pas interrompre le traitement d'une éventuelle notification tardive d'une transaction antérieure.
