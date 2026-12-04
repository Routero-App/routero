-- New-customer offer: US$69 PER MONTH for the first 2 months of Distribution (US$138 charged once up front), not US$69 for both
-- months (Matias, Dec 3 2026). Stripe charges the one-time offer line today and starts US$99/month at trial_end; the amount of that
-- line comes from this row. The Stripe one-time price behind `stripe_precio` must be replaced by a US$138 price (venta/COBROS.md).
update routero_private.ofertas set monto_centavos = 13800 where id = 'distribucion-2m-69' and meses = 2;
