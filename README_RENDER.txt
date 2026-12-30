PremixLog v2.33 — Hospedagem & Teste em Tempo Real no Render (onrender.com)

1. Suba este ZIP (extraido) para um repositorio GitHub (ex.: premixlog-sistema).
2. No Render (dashboard.render.com): New > Web Service > conecte o repo.
   - Runtime: Node
   - Build Command: (deixe vazio)
   - Start Command: npm start
3. Assim que ficar Live (ex.: https://premixlog-sistema.onrender.com):
   - Abra /sistema (ou /) para operar o painel.
   - Dispare a cotacao no WhatsApp: o link ja sai como https://.../cotacao?d=... (CPF + senha + cadastro de frota).
   - Quando o parceiro responder, o servidor grava em /api/quote-reply e o painel atualiza em tempo real (polling a cada 8s).
   - Ao clicar Contratar, informe o horario para encostar no CD e dispare o numero da carga como senha/aceite via WhatsApp.
