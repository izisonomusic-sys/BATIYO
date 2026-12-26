# PayDunya — Intégration retirée

PayDunya n'est plus utilisé pour initier les nouveaux abonnements BATIYO. La fonction \`paydunya-softpay\` renvoie HTTP 410 (\`provider_disabled\`).

Les nouveaux paiements d'abonnement sont initialisés par la fonction Supabase \`payment-router\` et le checkout hébergé SASPay. Voir [SASPAY_SETUP.md](./SASPAY_SETUP.md) pour la configuration et l'URL du webhook.

L'ancienne fonction \`paydunya-webhook\` est conservée temporairement pour traiter, le cas échéant, une notification tardive concernant un paiement PayDunya déjà engagé avant son retrait. Aucune nouvelle tentative ne doit être lancée avec PayDunya.
